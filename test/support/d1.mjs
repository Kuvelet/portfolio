import { DatabaseSync } from 'node:sqlite';

// Match the subset of D1 used by the Worker, executing real SQL in memory.
export function makeTestDb() {
  const db = new DatabaseSync(':memory:');
  const wrap = (statement, values = []) => ({
    bind: (...args) => wrap(statement, args),
    run: async () => ({ meta: statement.run(...values) }),
    all: async () => ({ results: statement.all(...values) })
  });
  return {
    prepare: sql => wrap(db.prepare(sql)),
    batch: async statements => Promise.all(statements.map(stmt => stmt.run())),
    close: () => db.close()
  };
}
