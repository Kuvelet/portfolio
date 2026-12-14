import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/storage.mjs';
import { refreshOne, relevantNotes, repository } from '../server/refresh.mjs';
import worker from '../server/worker.mjs';
import { makeTestDb } from './support/d1.mjs';

const hour = 3600000;
const start = Date.UTC(2026, 10, 12);
const card = n => ({
  title: 'Shipping report ' + n, description: 'Shipment review', tags: ['SQL'],
  url: 'https://github.com/Kuvelet/Report-' + n
});
const env = { OPENAI_API_KEY: 'offline-placeholder' };
const source = { path: 'README.md', text: 'This text should never be stored.' };
const read = async () => ({ revision: 'rev1', sources: [source] });
const summary = 'Highlights freight exceptions by destination.';
const summarize = async () => summary;
async function storage(t) {
  const db = makeTestDb();
  t.after(db.close);
  return openStore(db);
}
const options = (now = start) => ({ now, read, summarize });

test('accepts only explicitly linked repositories on the portfolio owner’s account', () => {
  assert.equal(repository(card(1)), 'Kuvelet/report-1');
  assert.equal(repository({ repositoryUrl: card(1).url, url: 'https://example.net/' }), 'Kuvelet/report-1');
  for (const url of ['https://github.com/Other/Example', 'https://github.com.evil.test/Kuvelet/Ab',
    'https://kuvelet.github.io/portfolio/az-nya/', 'https://github.com/Kuvelet/../Other',
    'http://github.com/Kuvelet/Report', 'https://github.com/Kuvelet/Report?redirect=true']) {
    assert.equal(repository({ url }), null);
  }
});

test('new projects take priority, unchanged commits avoid model calls, and changed sources refresh', async t => {
  const store = await storage(t);
  const gallery = [card(1)];
  assert.equal(await refreshOne(env, gallery, store, options()), 'updated');
  assert.equal(await refreshOne(env, gallery, store, options(start + hour)), 'current');
  gallery.push(card(2));
  const later = start + 25 * hour;
  assert.equal(await refreshOne(env, gallery, store, options(later)), 'updated');
  const stored = await store.list();
  assert.equal(stored[1].repo, 'Kuvelet/report-2');
  assert.equal(stored[1].summary, summary);
  assert.deepEqual(stored[1].paths, ['README.md']);
  assert.ok(!JSON.stringify(stored).includes(source.text));
  assert.equal(await refreshOne(env, gallery, store, {
    now: later + hour, read: async (repo, { previousRevision }) => {
      assert.equal(repo, 'Kuvelet/report-1');
      assert.equal(previousRevision, 'rev1');
      return { revision: previousRevision, sources: [] };
    }, summarize: () => assert.fail('no second request')
  }), 'unchanged');
  assert.equal(await refreshOne(env, gallery.slice(0, 1), store, {
    now: later + 26 * hour, read: async () => ({ revision: 'rev2', sources: [source] }),
    summarize: async () => 'Changed facts.'
  }), 'updated');
  const latest = await store.list();
  assert.equal(latest.length, 1);
  assert.equal(latest[0].summary, 'Changed facts.');
});

test('transient failures back off, stale notes expire and private or removed projects lose their notes', async t => {
  const store = await storage(t);
  const gallery = [card(1)];
  await refreshOne(env, gallery, store, options());
  const later = start + 25 * hour;
  const input = { question: 'How do you handle freight?', history: [] };
  assert.equal(await refreshOne(env, gallery, store, {
    now: later, read: async () => { throw new Error('network timeout'); }
  }), 'retry');
  assert.equal(await refreshOne(env, gallery, store, options(later + hour)), 'current');
  const cached = await store.list();
  assert.deepEqual(relevantNotes(gallery, cached, input, later), [{ title: gallery[0].title, summary }]);
  assert.deepEqual(relevantNotes(gallery, cached, input, start + 48 * hour), []);
  assert.deepEqual(relevantNotes([card(9)], cached, input, later), []);
  assert.equal(await refreshOne(env, gallery, store, {
    now: later + 3 * hour, read: async () => { throw Object.assign(new Error(), { unavailable: true }); }
  }), 'unavailable');
  assert.deepEqual(relevantNotes(gallery, await store.list(), input, later), []);
});

test('automatic summaries stop after 20 requests per UTC day and restart the next day', async t => {
  const store = await storage(t);
  const gallery = Array.from({ length: 21 }, (_, n) => card(n));
  let calls = 0;
  for (let n = 0; n <= 20; n++) {
    const result = await refreshOne(env, gallery, store, {
      ...options(start + n * 600000), summarize: async () => { calls++; return summary; }
    });
    assert.equal(result, n < 20 ? 'updated' : 'limited');
  }
  assert.equal(calls, 20);
  assert.equal(await refreshOne(env, gallery, store, options(start + 24 * hour)), 'updated');
});

test('a missing key never starts scheduled network traffic', async t => {
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('no connection expected'));
  await worker.scheduled({}, {});
  assert.equal(network.mock.calls.length, 0);
  const result = await worker.fetch(new Request('https://example.org/health'), {});
  assert.deepEqual(await result.json(), { configured: false });
});
