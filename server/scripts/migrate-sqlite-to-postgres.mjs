import { DatabaseSync } from 'node:sqlite';
import { createPostgresPool, migrateSqliteToPostgres } from '../src/platform/postgres-redis.mjs';

const sqlitePath = process.env.HALAA_DB || 'halaa.sqlite';
const pool = await createPostgresPool();
if (!pool) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const sqliteDb = new DatabaseSync(sqlitePath, { readOnly: true });
const client = await pool.connect();
try {
  const summary = await migrateSqliteToPostgres({
    sqliteDb,
    pgClient: client,
    log: (line) => console.log(line),
  });
  console.log(JSON.stringify({ ok: true, summary }, null, 2));
} finally {
  client.release();
  await pool.end();
  sqliteDb.close();
}
