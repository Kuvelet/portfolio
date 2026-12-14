import assert from 'node:assert/strict';
import test from 'node:test';
import { openStore } from '../server/storage.mjs';
import { makeTestDb } from './support/d1.mjs';

function database(t) {
  const db = makeTestDb();
  t.after(db.close);
  return db;
}

test('stores only project fields, replaces retry entries, and removes a single repository', async t => {
  const db = database(t);
  const store = await openStore(db);
  assert.deepEqual(await store.list(), []);
  const retry = { repo: 'kuvelet/example', revision: '', summary: '', paths: [], checkedAt: 0, lastAttempt: 1 };
  await store.save(retry);
  assert.deepEqual(await store.list(), [retry]);
  const updated = {
    ...retry, revision: 'a'.repeat(40), summary: "Can’s app reads the user's file.",
    paths: ['README.md', 'docs/data file.md'], checkedAt: 2, lastAttempt: 2
  };
  await store.save({ ...updated, extraField: 'unrelated' });
  await store.save({ ...retry, repo: 'kuvelet/other' });
  await store.remove('kuvelet/other');
  assert.deepEqual(await (await openStore(db)).list(), [updated]);
});

test('concurrent openings share setup and a failed setup can be retried', async t => {
  const db = database(t);
  const original = db.batch;
  let calls = 0;
  db.batch = async statements => {
    if (++calls === 1) throw new Error('temporarily unavailable');
    return original(statements);
  };
  await assert.rejects(openStore(db), /unavailable/);
  await Promise.all([openStore(db), openStore(db)]);
  assert.equal(calls, 2);
});

test('independent bindings share atomic UTC quotas without stale-day resets', async t => {
  const db = database(t);
  const stores = await Promise.all([openStore(db), openStore({ ...db })]);
  const midnight = Date.UTC(2026, 11, 15);
  const calls = Array.from({ length: 60 }, (_, i) => stores[i % 2].reserve('chat', '7', midnight - 1));
  assert.equal((await Promise.all(calls)).filter(Boolean).length, 7);
  const [store] = stores;
  assert.equal(await store.reserve('summary', 1, midnight - 1), true);
  assert.equal(await store.reserve('summary', 1, midnight - 1), false);
  assert.equal(await store.reserve('chat', 1, midnight), true);
  assert.equal(await store.reserve('chat', 100, midnight - 1), false);
  assert.equal(await store.reserve('chat', 1, midnight + 1), false);
});

test('disabled and invalid budgets never reserve a call', async t => {
  const store = await openStore(database(t));
  for (const limit of [0, -1, 1.3, NaN, '', '0', 'abc', null, undefined]) {
    assert.equal(await store.reserve('chat', limit), false);
  }
  assert.equal(await store.reserve('chat', 1), true);
  assert.equal(await store.reserve('chat', 1), false);
});
