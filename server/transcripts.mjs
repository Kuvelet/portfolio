const minute = 60_000;
const idle = 15 * minute;
const lifetime = 24 * 60 * minute;
const ready = new WeakSet();

async function setup(db) {
  if (ready.has(db)) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS transcript_queue (
    id TEXT PRIMARY KEY, conversation TEXT UNIQUE, turns TEXT NOT NULL,
    lastAt INTEGER NOT NULL, dueAt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
  )`).run();
  ready.add(db);
}

export async function recordTurn(db, { conversationId, question, answer }, now = Date.now()) {
  await setup(db);
  const turn = JSON.stringify({ question, answer });
  // Close an idle conversation even if the scheduled delivery hasn't run yet.
  // A D1 batch commits both statements together. Closed rows have no browser ID.
  await db.batch([
    db.prepare('UPDATE transcript_queue SET conversation = NULL WHERE conversation = ? AND dueAt <= ?')
      .bind(conversationId, now),
    db.prepare(`INSERT INTO transcript_queue (id, conversation, turns, lastAt, dueAt)
      VALUES (?, ?, json_array(json(?)), ?, ?)
      ON CONFLICT(conversation) DO UPDATE SET
        turns = json_insert(turns, '$[#]', json(?)),
        lastAt = max(lastAt, excluded.lastAt), dueAt = max(dueAt, excluded.dueAt)`)
      .bind(crypto.randomUUID(), conversationId, turn, now, now + idle, turn)
  ]);
}

export async function purgeExpired(db, now = Date.now()) {
  await setup(db);
  const { meta } = await db.prepare('DELETE FROM transcript_queue WHERE lastAt <= ?').bind(now - lifetime).run();
  return meta.changes;
}

export async function claimDue(db, now = Date.now()) {
  await purgeExpired(db, now);
  // Detach and lease in one write. Without an acknowledgement the same ID
  // and content return after 5, 10, 20, 40 and then 60 minutes per attempt.
  const { results } = await db.prepare(`UPDATE transcript_queue SET
      conversation = NULL, dueAt = ? + ? * min(60, 5 << min(attempts, 4)), attempts = attempts + 1
    WHERE id IN (SELECT id FROM transcript_queue WHERE dueAt <= ? ORDER BY dueAt LIMIT 5)
    RETURNING id, turns`).bind(now, minute, now).all();
  return results.map(({ id, turns }) => ({ id, turns: JSON.parse(turns) }));
}

export async function acknowledge(db, ids) {
  if (!ids.length) return 0;
  await setup(db);
  const placeholders = ids.map(() => '?').join(', ');
  const { meta } = await db.prepare(`DELETE FROM transcript_queue
    WHERE conversation IS NULL AND attempts > 0 AND id IN (${placeholders})`).bind(...ids).run();
  return meta.changes;
}
