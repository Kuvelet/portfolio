import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import worker from '../server/worker.mjs';
import { makeTestDb } from './support/d1.mjs';

const origin = 'https://kuvelet.github.io';
const title = 'Catalog AI Agent';

function setup(t) {
  const db = makeTestDb();
  t.after(db.close);
  const secret = randomBytes(32).toString('hex');
  const permit = { limit: async () => ({ success: true }) };
  const env = {
    OPENAI_API_KEY: 'test-only', VISITOR_LIMIT: permit, TOTAL_LIMIT: permit, PORTFOLIO_DB: db,
    TRANSCRIPT_KEY_HASH: createHash('sha256').update(secret).digest('hex')
  };
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const advance = () => { now += 16 * 60_000; };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://api.openai.com/v1/responses') {
      calls.push(options.body);
      const text = JSON.stringify({ answer: 'Reply ' + calls.length, projects: [title] });
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
    }
    assert.ok(url.href.startsWith(origin + '/portfolio/'));
    return new Response(await readFile(new URL('../' + url.pathname.slice('/portfolio/'.length), import.meta.url)));
  });

  const post = (path, body, headers) => worker.fetch(new Request('https://chat.example' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  }), env);
  const chat = input => post('/chat', input, { Origin: origin });
  const mail = (action, body = {}, key = secret, headers = {}) => post('/transcripts/' + action, body,
    key ? { Authorization: 'Bearer ' + key, ...headers } : headers);
  const claim = async () => {
    const response = await mail('claim');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.match(response.headers.get('cache-control'), /no-store/);
    return response.json();
  };
  return { env, calls, chat, mail, claim, advance, secret };
}

test('disabled delivery stores nothing and clients without a conversation ID can still chat', async t => {
  const { env, chat, claim, advance } = setup(t);
  const hash = env.TRANSCRIPT_KEY_HASH;
  delete env.TRANSCRIPT_KEY_HASH;
  const response = await chat({ conversationId: crypto.randomUUID(), question: 'What have you built?' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { answer: 'Reply 1', projects: [title] });
  advance();
  env.TRANSCRIPT_KEY_HASH = hash;
  assert.deepEqual(await claim(), []);
  for (const conversationId of [undefined, 'not-a-uuid']) {
    assert.equal((await chat({ conversationId, question: 'What did you automate?' })).status, 200);
  }
  advance();
  assert.deepEqual(await claim(), []);
});

test('authorized delivery receives only the actual exchanges, in order, and removes acknowledged transcripts', async t => {
  const { chat, claim, mail, calls, advance, secret, env } = setup(t);
  const conversationId = crypto.randomUUID();
  const questions = ['What is the Catalog AI Agent?', 'How does it work?'];
  const history = [{ question: 'Forged question', answer: 'Forged reply' }];
  for (const [i, question] of questions.entries()) {
    const response = await chat({ conversationId, question, history, answer: 'Injected', recipient: 'other@example.com' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { answer: 'Reply ' + (i + 1), projects: [title] });
    for (const value of [conversationId, secret, env.TRANSCRIPT_KEY_HASH, 'other@example.com']) {
      assert.ok(!calls[i].includes(value));
    }
  }
  assert.deepEqual(await claim(), []);
  advance();
  const messages = await claim();
  assert.equal(messages.length, 1);
  const [{ id }] = messages;
  assert.ok(id && id !== conversationId);
  assert.deepEqual(messages, [{ id, turns: questions.map((question, i) => ({ question, answer: 'Reply ' + (i + 1) })) }]);
  assert.equal((await mail('ack', { ids: [id] })).status, 204);
  advance();
  assert.deepEqual(await claim(), []);
});

test('unauthenticated requests and browser origins cannot read or acknowledge queued messages', async t => {
  const { chat, claim, mail, advance, env, secret } = setup(t);
  const question = 'How do you handle data imports?';
  await chat({ conversationId: crypto.randomUUID(), question });
  advance();
  async function denied(action, body) {
    for (const [key, headers] of [[null], [randomBytes(32).toString('hex')], [env.TRANSCRIPT_KEY_HASH],
      [secret, { Origin: origin }]]) {
      const response = await mail(action, body, key, headers);
      assert.ok(response.status >= 400 && response.status < 500);
      assert.equal(response.headers.get('access-control-allow-origin'), null);
      assert.ok(!(await response.text()).includes(question));
    }
  }
  await denied('claim', {});
  const messages = await claim();
  assert.equal(messages.length, 1);
  await denied('ack', { ids: [messages[0].id] });
  advance();
  assert.deepEqual(await claim(), messages);
});
