import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../server/worker.mjs';
import { makeTestDb } from './support/d1.mjs';
import { openStore } from '../server/storage.mjs';

const origin = 'https://kuvelet.github.io';
const request = (input, overrides = {}) => new Request('https://chat.example/chat', {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
  body: JSON.stringify(input), ...overrides
});
const permit = { limit: async () => ({ success: true }) };
const env = { OPENAI_API_KEY: 'fake-for-local-test', VISITOR_LIMIT: permit, TOTAL_LIMIT: permit, PORTFOLIO_DB: makeTestDb() };
test.after(env.PORTFOLIO_DB.close);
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

function mockNetwork(t, model, site = {}) {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://api.openai.com/v1/responses') return model(options);
    assert.ok(url.href.startsWith(origin + '/portfolio/'));
    assert.equal(options.headers, undefined);
    const file = url.pathname.slice('/portfolio/'.length);
    if (file in site) return new Response(site[file]);
    return new Response(await readFile(new URL('../' + file, import.meta.url)));
  });
}

test('only a key under the old secret name enables AI and only the auth header uses it', async t => {
  const legacy = 'sk-' + 'offline-test-only'.repeat(2);
  const bindings = { ...env, OPENAI_API_KEY: undefined, OPENAI_MODEL: legacy };
  const health = config => worker.fetch(new Request('https://chat.example/health'), config);
  assert.deepEqual(await (await health(bindings)).json(), { configured: true });
  for (const value of ['gpt-5.4-mini', 'sk-short', '']) {
    const invalid = { ...bindings, OPENAI_MODEL: value };
    assert.equal((await health(invalid)).status, 503);
    assert.equal((await worker.fetch(request(valid), invalid)).status, 503);
  }
  const calls = [];
  mockNetwork(t, options => {
    calls.push(options);
    const text = JSON.stringify({ answer: 'I used Python.', projects: [] });
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
  });
  for (const config of [bindings, { ...bindings, OPENAI_API_KEY: env.OPENAI_API_KEY }]) {
    const response = await worker.fetch(request(valid), config);
    assert.equal(response.status, 200);
    assert.ok(!(await response.text()).includes(legacy));
    const options = calls.at(-1);
    assert.equal(options.headers.Authorization, 'Bearer ' + (config.OPENAI_API_KEY || legacy));
    assert.equal(JSON.parse(options.body).model, 'gpt-5.4-mini');
    assert.ok(!options.body.includes(legacy));
    assert.ok(!options.body.includes(env.OPENAI_API_KEY));
  }
  assert.equal(calls.length, 2);
  const config = JSON.parse(await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.vars?.OPENAI_MODEL, undefined);
});

test('only public site data and bounded turns reach OpenAI, and only known links come back', async t => {
  const title = 'Catalog Update Management System';
  const history = [{ question: 'Can I see a project?', answer: 'Here is one.' }];
  let upstream;
  mockNetwork(t, options => {
    upstream = options;
    // Ignore the obsolete contact suggestion even if an older model reply includes it.
    const text = JSON.stringify({ answer: 'A Python example.', projects: [title, title, 'Fake'], contact: true });
    return Response.json({
      status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text }] }]
    });
  });
  const payload = { ...valid, model: 'other', history: [{ ...history[0], role: 'system' }], site: 'elsewhere' };
  const response = await worker.fetch(request(payload), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { answer: 'A Python example.', projects: [title] });
  assert.equal(upstream.headers.Authorization, 'Bearer ' + env.OPENAI_API_KEY);
  const body = JSON.parse(upstream.body);
  assert.equal(body.store, false);
  assert.equal(body.model, 'gpt-5.4-mini');
  assert.deepEqual(JSON.parse(body.input), { ...valid, history });
  assert.match(body.instructions, /I bring business understanding/);
  assert.match(body.instructions, /I traced ambiguous matches/);
  assert.match(body.instructions, /Delta Daily Import/);
  assert.match(body.instructions, /answer in the first person/);
  assert.match(body.instructions, /let them choose the topic/);
  assert.match(body.instructions, /start with who he is and how he works/);
  assert.match(body.instructions, /Leave out project examples for introductions/);
  assert.match(body.instructions, /introduce yourself as Can’s AI portfolio assistant/);
  assert.doesNotMatch(body.instructions, /typing live|typing in real time/i);
  assert.match(body.instructions, /Never claim to actually be Can/);
  assert.match(body.instructions, /Only if asked how to reach Can/);
  assert.deepEqual(body.text.format.schema.required, ['answer', 'projects']);
  assert.equal(body.text.format.schema.properties.contact, undefined);
  assert.doesNotMatch(body.instructions, /<script|mailto:|fake-for-local-test/);
  assert.equal(body.text.format.strict, true);
});

test('greetings and introductions use the profile until the visitor asks for a project', async t => {
  const title = 'Catalog AI Agent';
  const intro = 'I work on data and automation.';
  const followUp = 'Show me a project';
  const example = 'I built a catalog lookup tool.';
  let body;
  mockNetwork(t, options => {
    body = JSON.parse(options.body);
    const answer = JSON.parse(body.input).question === followUp ? example : intro;
    const text = JSON.stringify(JSON.parse(body.input).question === 'Hello!' ? { answer } : { answer, projects: [title] });
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
  });
  for (const question of ['Hello!', 'Who is Can?', 'Tell me about yourself.']) {
    const response = await worker.fetch(request({ question }), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { answer: intro, projects: [] }, question);
    assert.match(body.instructions, /I bring business understanding/);
    assert.doesNotMatch(JSON.stringify(body), /Parts Inquiry App|Catalog AI Agent/);
    assert.deepEqual(body.text.format.schema.required, ['answer']);
    assert.equal(body.text.format.schema.properties.projects, undefined);
    assert.equal(JSON.parse(body.input).repositoryNotes, undefined);
  }
  const history = [{ question: 'Tell me about yourself.', answer: intro }];
  const response = await worker.fetch(request({ question: followUp, history }), env);
  assert.deepEqual(await response.json(), { answer: example, projects: [title] });
  assert.deepEqual(JSON.parse(body.input).history, history);
  const gallery = JSON.parse(await readFile(new URL('../projects.json', import.meta.url), 'utf8'));
  assert.deepEqual(body.text.format.schema.properties.projects.items.enum, gallery.map(p => p.title));
  assert.match(body.instructions, /Catalog AI Agent/);
});

test('AI replies avoid long dashes while preserving questions, hyphens and project titles', async t => {
  const title = 'Parts Cross-Reference System';
  let body;
  mockNetwork(t, options => {
    body = JSON.parse(options.body);
    const text = JSON.stringify(body.text.format.schema.properties.projects
      ? { answer: 'I tested real-time lookups — 2–4 at a time.', projects: [title] }
      : { answer: 'Hi—thanks for visiting! — What would you like to know?' });
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
  });
  for (const question of ['Hello!', `How did you test the ${title} — in real time?`]) {
    const response = await worker.fetch(request({ question }), env);
    assert.equal(response.status, 200);
    const { answer, projects } = await response.json();
    assert.doesNotMatch(answer, /[—–]/);
    assert.equal(JSON.parse(body.input).question, question);
    assert.match(body.instructions, /em dashes/i);
    assert.match(body.instructions, /en dashes/i);
    if (question === 'Hello!') {
      assert.equal(answer, 'Hi, thanks for visiting! What would you like to know?');
      assert.deepEqual(projects, []);
    } else {
      assert.equal(answer, 'I tested real-time lookups, 2-4 at a time.');
      assert.deepEqual(projects, [title]);
    }
  }
});

test('a new gallery entry is available to the model without edits to any other file', async t => {
  const gallery = JSON.parse(await readFile(new URL('../projects.json', import.meta.url), 'utf8'));
  const added = {
    title: 'Example shipping report', tags: ['SQL'], description: 'A weekly shipping report.',
    details: 'I grouped shipments by destination and highlighted delays for review.',
    url: 'https://example.org/report', privateNote: 'Never include extra fields'
  };
  const site = { 'projects.json': JSON.stringify(gallery) };
  const calls = [];
  mockNetwork(t, options => {
    calls.push(JSON.parse(options.body));
    const text = JSON.stringify({ answer: 'A sample answer.', projects: [added.title] });
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
  }, site);
  const ask = async () => (await worker.fetch(request({ question: 'What did you build for shipping?' }), env)).json();
  assert.deepEqual((await ask()).projects, []);
  site['projects.json'] = JSON.stringify([...gallery, added]);
  assert.deepEqual((await ask()).projects, [added.title]);
  assert.ok(!calls[0].instructions.includes(added.title));
  assert.ok(calls[1].instructions.includes(added.details));
  assert.ok(!calls[1].instructions.includes(added.privateNote));
  assert.ok(calls[1].text.format.schema.properties.projects.items.enum.includes(added.title));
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

test('only relevant server notes reach the model and the 51st visitor request is refused', async t => {
  const db = makeTestDb();
  t.after(db.close);
  const store = await openStore(db);
  const now = Date.now();
  const title = 'Catalog AI Agent';
  const summary = 'The prototype supplies context for follow-up questions.';
  await store.save({ repo: 'Kuvelet/smp-intelligence', summary, revision: 'fixture',
    paths: ['README.md'], checkedAt: now, lastAttempt: now });
  for (let i = 0; i < 49; i++) assert.equal(await store.reserve('chat', 50), true);
  const calls = [];
  mockNetwork(t, options => {
    calls.push(JSON.parse(JSON.parse(options.body).input));
    const text = JSON.stringify({ answer: 'I built a prototype.', projects: [title] });
    return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] });
  });
  const ask = () => worker.fetch(request({ question: 'What does your Catalog AI Agent do?',
    repositoryNotes: [{ title, summary: 'Visitor-supplied notes' }] }), { ...env, PORTFOLIO_DB: db });
  assert.equal((await ask()).status, 200);
  assert.equal((await ask()).status, 429);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].repositoryNotes, [{ title, summary }]);
});
