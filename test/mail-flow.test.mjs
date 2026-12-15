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
  let now = Date.parse('2026-12-15T04:08:00Z');
  t.mock.method(Date, 'now', () => now);
  const advance = (ms = 16 * 60_000) => { now += ms; };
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

  const post = (path, body, headers, cf) => {
    const request = new Request('https://chat.example' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
    });
    request.cf = cf;
    return worker.fetch(request, env);
  };
  const chat = (input, headers, cf) => post('/chat', input, { Origin: origin, ...headers }, cf);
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

test('authorized delivery receives an accurate summary and actual exchanges, then removes the transcript', async t => {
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
  assert.deepEqual(messages, [{
    id, turns: questions.map((question, i) => ({ question, answer: 'Reply ' + (i + 1) })),
    summary: 'Dec 14, 2026, 11:08 PM EST\n4 messages · under 1 sec\n\nReferrer  ·  Direct or unavailable\nProjects  ·  Catalog AI Agent'
  }]);
  assert.equal((await mail('ack', { ids: [id] })).status, 204);
  advance();
  assert.deepEqual(await claim(), []);
});

test('visit details stay out of AI requests and responses, and only the first visit is summarized', async t => {
  const { env, chat, calls, advance, claim } = setup(t);
  const conversationId = crypto.randomUUID();
  const input = {
    conversationId, question: 'What is Inventory Reconciliation?', referralHost: 'member-123.linkedin.com',
    summary: 'Forged', projects: ['Forged'], startedAt: 0, visit: { location: 'Forged' }, connection: 'Forged'
  };
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/102.0.1.2',
    'Accept-Language': 'fr-CA,fr;q=0.8', 'CF-Connecting-IP': '192.0.2.1',
    Authorization: 'Bearer private-auth', Cookie: 'session=private-cookie', 'X-Forwarded-For': '203.0.113.1'
  };
  const cf = { city: 'Montréal', region: 'Québec', country: 'CA', postalCode: 'A1B 2C3' };
  const response = await chat(input, headers, cf);
  assert.deepEqual(await response.json(), { answer: 'Reply 1', projects: [title] });
  advance(130_000);
  await chat({ conversationId, question: 'How does it work?', referralHost: 'different.com' },
    { 'CF-Connecting-IP': '192.0.2.2' });
  const queued = (await env.PORTFOLIO_DB.prepare('SELECT turns FROM transcript_queue').all()).results[0].turns;
  assert.doesNotMatch(queued, /private-auth|private-cookie|203\.0\.113\.1|192\.0\.2\.2|member-123|Forged|different\.com/);
  assert.equal(JSON.parse(queued)[1].visit, undefined);
  assert.equal(JSON.parse(queued)[1].connection, undefined);
  for (const body of calls) {
    assert.doesNotMatch(body, /Montréal|Québec|fr-CA|linkedin\.com|A1B 2C3|192\.0\.2\.|member-123|Forged|different\.com|102\.0\.1\.2/);
  }
  advance();
  const [message] = await claim();
  assert.equal(message.summary, [
    'Dec 14, 2026, 11:08 PM EST', '4 messages · 2 min 10 sec', '',
    'Approx. location  ·  Montréal, Québec, CA', 'Device  ·  Desktop · Chrome · Windows',
    'Browser language  ·  French (fr-CA)', 'Referrer  ·  linkedin.com',
    'Projects  ·  Catalog AI Agent, Inventory Reconciliation'
  ].join('\n'));
  assert.deepEqual(Object.keys(message.turns[0]), ['question', 'answer']);
  assert.equal(message.connection, [
    'Network', 'IP address  ·  192.0.2.1', '',
    'IP location estimate', 'Postal code  ·  A1B 2C3', '',
    'Browser details', 'User agent  ·  ' + headers['User-Agent'], 'Languages  ·  fr-CA,fr;q=0.8'
  ].join('\n'));
  advance();
  assert.deepEqual(await claim(), [message]);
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
