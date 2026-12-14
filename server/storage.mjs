// Initialize once per D1 binding. Concurrent cold starts use idempotent DDL.
const ready = new WeakMap();

export async function openStore(db) {
  if (!ready.has(db)) {
    const setup = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS project_notes (
        repo TEXT PRIMARY KEY, revision TEXT NOT NULL, summary TEXT NOT NULL,
        paths TEXT NOT NULL, checkedAt INTEGER NOT NULL, lastAttempt INTEGER NOT NULL
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS daily_calls (
        kind TEXT PRIMARY KEY, day INTEGER NOT NULL, used INTEGER NOT NULL
      )`)
    ]);
    ready.set(db, setup.catch(error => {
      ready.delete(db);
      throw error;
    }));
  }
  await ready.get(db);

  return {
    async list() {
      const { results } = await db.prepare('SELECT * FROM project_notes ORDER BY repo').all();
      return results.map(row => ({ ...row, paths: JSON.parse(row.paths) }));
    },

    async save({ repo, revision, summary, paths, checkedAt, lastAttempt }) {
      await db.prepare(`INSERT OR REPLACE INTO project_notes
        (repo, revision, summary, paths, checkedAt, lastAttempt) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(repo, revision, summary, JSON.stringify(paths), checkedAt, lastAttempt).run();
    },

    async remove(repo) {
      await db.prepare('DELETE FROM project_notes WHERE repo = ?').bind(repo).run();
    },

    async reserve(kind, limit, now = Date.now()) {
      if (typeof limit === 'string' && /^\d+$/.test(limit)) limit = Number(limit);
      if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isFinite(now)) return false;
      const day = Math.floor(now / 86_400_000);
      // D1 serializes this single conditional write across all Worker locations.
      // A delayed request from yesterday cannot roll the counter backward.
      const { meta } = await db.prepare(`INSERT INTO daily_calls(kind, day, used) VALUES (?, ?, 1)
        ON CONFLICT(kind) DO UPDATE SET
          day = excluded.day,
          used = CASE WHEN day < excluded.day THEN 1 ELSE used + 1 END
        WHERE day < excluded.day OR (day = excluded.day AND used < ?)`)
        .bind(kind, day, limit).run();
      return meta.changes === 1;
    }
  };
}
