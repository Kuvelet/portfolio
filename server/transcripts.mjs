const minute = 60_000;
const idle = 15 * minute;
const lifetime = 24 * 60 * minute;
const ready = new WeakSet();

function elapsed(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (!seconds) return 'under 1 sec';
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return parts.map((value, i) => value && value + [' hr', ' min', ' sec'][i]).filter(Boolean).join(' ');
}

function languageName(code) {
  try {
    const name = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' }).of(code.split('-')[0]);
    if (name) return name + ' (' + code + ')';
  } catch {
    // Some browser tags have no localized name.
  }
  return code;
}

function mailSummary(entries, lastAt) {
  const { startedAt, visit = {} } = entries[0];
  if (!Number.isFinite(startedAt)) return undefined; // Queued before summaries were enabled.
  const date = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  }).format(startedAt);
  const device = [visit.device, visit.browser, visit.os].filter(Boolean).join(' · ');
  const projects = [...new Set(entries.flatMap(entry => entry.projects || []))];
  const lines = [date, entries.length * 2 + ' messages · ' + elapsed(lastAt - startedAt), ''];
  if (visit.location) lines.push('Approx. location  ·  ' + visit.location);
  if (device) lines.push('Device  ·  ' + device);
  if (visit.language) lines.push('Browser language  ·  ' + languageName(visit.language));
  lines.push('Referrer  ·  ' + (visit.referrer || 'Direct or unavailable'));
  if (projects.length) lines.push('Projects  ·  ' + projects.join(', '));
  return lines.join('\n');
}

async function setup(db) {
  if (ready.has(db)) return;
  await db.prepare(`CREATE TABLE IF NOT EXISTS transcript_queue (
    id TEXT PRIMARY KEY, conversation TEXT UNIQUE, turns TEXT NOT NULL,
    lastAt INTEGER NOT NULL, dueAt INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
  )`).run();
  ready.add(db);
}

export async function recordTurn(db, { conversationId, question, answer, projects, startedAt, visit, connection }, now = Date.now()) {
  await setup(db);
  // Store visit details just once, on the first turn of each queued conversation.
  const turn = { question, answer, projects };
  const first = JSON.stringify({ ...turn, startedAt, visit, connection });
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
      .bind(crypto.randomUUID(), conversationId, first, now, now + idle, JSON.stringify(turn))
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
    RETURNING id, turns, lastAt`).bind(now, minute, now).all();
  return results.map(({ id, turns, lastAt }) => {
    const entries = JSON.parse(turns);
    const summary = mailSummary(entries, lastAt);
    const connection = entries[0]?.connection;
    const transcript = entries.map(({ question, answer }) => ({ question, answer }));
    return { id, turns: transcript, ...(summary && { summary }), ...(connection && { connection }) };
  });
}

export async function acknowledge(db, ids) {
  if (!ids.length) return 0;
  await setup(db);
  const placeholders = ids.map(() => '?').join(', ');
  const { meta } = await db.prepare(`DELETE FROM transcript_queue
    WHERE conversation IS NULL AND attempts > 0 AND id IN (${placeholders})`).bind(...ids).run();
  return meta.changes;
}
