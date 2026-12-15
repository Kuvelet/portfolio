import assert from 'node:assert/strict';
import test from 'node:test';
import { acknowledge, claimDue, purgeExpired, recordTurn } from '../server/transcripts.mjs';
import { makeTestDb } from './support/d1.mjs';

const minute = 60_000;
const idle = 15 * minute;
const first = { question: 'Hi!\nWhat do you do?', answer: 'I work on data.' };
const next = { question: 'What tools?', answer: 'SQL and Python.' };

function fixture(t) {
  const db = makeTestDb();
  t.after(db.close);
  const conversationId = crypto.randomUUID();
  const save = (turn, now, id = conversationId) => recordTurn(db, { conversationId: id, ...turn }, now);
  const ids = async () => (await db.prepare('SELECT id FROM transcript_queue').all()).results.map(row => row.id);
  return { db, conversationId, save, ids };
}

test('one ordered transcript per chat after 15 quiet minutes, without visitor metadata or supplied history', async t => {
  const { db, conversationId, save, ids } = fixture(t);
  await save({ ...first, visitor: 'private', history: [next] }, 0);
  await save(next, minute);
  await save(first, 0, crypto.randomUUID());
  assert.deepEqual(await claimDue(db, idle - 1), []);
  const [a] = await claimDue(db, idle);
  const [b] = await claimDue(db, idle + minute);
  assert.notEqual(a.id, b.id);
  assert.notEqual(b.id, conversationId);
  assert.deepEqual(b, { id: b.id, turns: [first, next] });
  assert.deepEqual(a, { id: a.id, turns: [first] });
  assert.equal(await acknowledge(db, [a.id, b.id]), 2);
  assert.deepEqual(await ids(), []);
});

test('a turn after the idle cutoff starts a new email even before the next tick', async t => {
  const { db, save, ids } = fixture(t);
  await save(first, 0);
  await save(next, idle);
  // An old row can be closed without ever having been claimed.
  assert.equal(await acknowledge(db, await ids()), 0);
  const [a] = await claimDue(db, idle + 1);
  assert.deepEqual(a.turns, [first]);
  assert.equal(await acknowledge(db, [a.id]), 1);
  const [b] = await claimDue(db, idle * 2);
  assert.notEqual(b.id, a.id);
  assert.deepEqual(b.turns, [next]);
});

test('overlapping ticks cannot claim an active delivery and a new turn survives its deletion', async t => {
  const { db, save } = fixture(t);
  await save(first, 0);
  const messages = (await Promise.all([claimDue(db, idle), claimDue({ ...db }, idle)])).flat();
  assert.equal(messages.length, 1);
  const { id } = messages[0];
  await save(next, idle + 2);
  assert.equal(await acknowledge(db, [id, id]), 1);
  assert.equal(await acknowledge(db, [id]), 0);
  assert.equal(await acknowledge(db, []), 0);
  assert.deepEqual((await claimDue(db, idle * 2 + 2)).map(m => m.turns), [[next]]);
});

test('delivery failures retry with the same ID and content and delay at most one hour', async t => {
  const { db, save, ids } = fixture(t);
  await save(first, 0);
  let now = idle;
  const messages = await claimDue(db, now);
  assert.equal(messages.length, 1);
  for (const delay of [5, 10, 20, 40, 60, 60]) {
    now += delay * minute;
    assert.deepEqual(await claimDue(db, now - 1), []);
    assert.deepEqual(await claimDue(db, now), messages);
  }
  assert.equal(await acknowledge(db, [messages[0].id]), 1);
  assert.deepEqual(await ids(), []);
});

test('polls are bounded and expired conversations are purged even without a poll', async t => {
  const { db, save, ids } = fixture(t);
  for (let i = 0; i < 7; i++) await save(first, i, crypto.randomUUID());
  assert.equal((await claimDue(db, idle + minute)).length, 5);
  assert.equal(await purgeExpired(db, idle * 2), 0);
  assert.equal(await purgeExpired(db, 24 * 60 * minute + 5), 6);
  assert.deepEqual(await claimDue(db, 24 * 60 * minute + 6), []);
  assert.deepEqual(await ids(), []);
});
