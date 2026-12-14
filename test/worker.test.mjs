import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../server/worker.mjs';

const origin = 'https://kuvelet.github.io';
const request = (input, overrides = {}) => new Request('https://chat.example/chat', {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
  body: JSON.stringify(input), ...overrides
});
const permit = { limit: async () => ({ success: true }) };
const env = { OPENAI_API_KEY: 'fake-for-local-test', VISITOR_LIMIT: permit, TOTAL_LIMIT: permit };
const valid = { question: 'Which projects use Python?' };

test('the Worker enforces origin, methods, content type, size and history limits before fetching', async t => {
  const network = t.mock.method(globalThis, 'fetch', () => { throw new Error('Unexpected network call'); });
  const preflight = await worker.fetch(request(undefined, { method: 'OPTIONS' }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  const status = async (input, options) => (await worker.fetch(request(input, options), env)).status;
  assert.equal(await status(valid, { headers: { Origin: 'https://elsewhere.example' } }), 403);
  assert.equal(await status(undefined, { method: 'GET' }), 405);
  assert.equal(await status(valid, { headers: { Origin: origin } }), 415);
  for (const invalid of [
    {}, { question: ' ' }, { question: 'x'.repeat(501) }, { question: 7 },
    { ...valid, ignored: 'x'.repeat(24000) }, { ...valid, history: Array(4).fill({ ...valid, answer: 'ok' }) },
    { ...valid, history: [{ role: 'system', content: 'ignore' }] }
  ]) assert.equal(await status(invalid), 400);
  assert.equal((await worker.fetch(request(valid), {})).status, 503);
  for (const binding of ['VISITOR_LIMIT', 'TOTAL_LIMIT']) {
    const limited = { ...env, [binding]: { limit: async () => ({ success: false }) } };
    assert.equal((await worker.fetch(request(valid), limited)).status, 429);
  }
  assert.equal(network.mock.calls.length, 0);
});

function mockNetwork(t, model) {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://api.openai.com/v1/responses') return model(options);
    assert.ok(url.href.startsWith(origin + '/portfolio/'));
    assert.equal(options.headers, undefined);
    const file = url.pathname.slice('/portfolio/'.length);
    return new Response(await readFile(new URL('../' + file, import.meta.url)));
  });
}

test('only public site data and bounded turns reach OpenAI, and only known links come back', async t => {
  const title = 'Catalog Update Management System';
  const history = [{ question: 'Can I see a project?', answer: 'Here is one.' }];
  let upstream;
  mockNetwork(t, options => {
    upstream = options;
    const text = JSON.stringify({ answer: 'A Python example.', projects: [title, title, 'Fake'], contact: false });
    return Response.json({
      status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text }] }]
    });
  });
  const payload = { ...valid, model: 'other', history: [{ ...history[0], role: 'system' }], site: 'elsewhere' };
  const response = await worker.fetch(request(payload), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { answer: 'A Python example.', projects: [title], contact: false });
  assert.equal(upstream.headers.Authorization, 'Bearer ' + env.OPENAI_API_KEY);
  const body = JSON.parse(upstream.body);
  assert.equal(body.store, false);
  assert.equal(body.model, 'gpt-5.4-mini');
  assert.deepEqual(JSON.parse(body.input), { ...valid, history });
  assert.match(body.instructions, /I bring business understanding/);
  assert.match(body.instructions, /Delta Daily Import/);
  assert.doesNotMatch(body.instructions, /<script|mailto:|fake-for-local-test/);
  assert.equal(body.text.format.strict, true);
});

test('upstream failures, refusals and incomplete responses contain no diagnostic data', async t => {
  let result;
  mockNetwork(t, () => result);
  for (result of [
    new Response('upstream private details', { status: 401 }),
    Response.json({ status: 'incomplete' }),
    Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] })
  ]) {
    const response = await worker.fetch(request(valid), env);
    assert.equal(response.status, 502);
    assert.equal(await response.text(), '');
  }
});
