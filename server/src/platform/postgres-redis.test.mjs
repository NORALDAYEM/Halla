import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { infrastructureConfig, migrateSqliteToPostgres, sqliteTypeToPostgres } from './postgres-redis.mjs';

test('postgres/redis config and sqlite migration SQL', async () => {
  assert.deepEqual(infrastructureConfig({ DATABASE_URL: 'postgres://x', REDIS_URL: 'redis://x' }), {
    databaseUrl: 'postgres://x',
    redisUrl: 'redis://x',
    postgresConfigured: true,
    redisConfigured: true,
  });
  assert.equal(sqliteTypeToPostgres('INTEGER'), 'BIGINT');
  assert.equal(sqliteTypeToPostgres('TEXT'), 'TEXT');

  const sqliteDb = new DatabaseSync(':memory:');
  sqliteDb.exec("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT); INSERT INTO settings VALUES('a','1'),('b','2')");
  const queries = [];
  const summary = await migrateSqliteToPostgres({
    sqliteDb,
    pgClient: { query: async (sql, params) => queries.push({ sql, params }) },
  });
  assert.deepEqual(summary, { settings: 2 });
  assert.match(queries[1].sql, /CREATE TABLE IF NOT EXISTS "settings"/);
  assert.equal(queries.filter((query) => query.sql.startsWith('INSERT')).length, 2);
  assert.equal(queries.at(-1).sql, 'COMMIT');
});
