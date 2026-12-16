export function infrastructureConfig(env = process.env) {
  return {
    databaseUrl: env.DATABASE_URL || '',
    redisUrl: env.REDIS_URL || '',
    postgresConfigured: Boolean(env.DATABASE_URL),
    redisConfigured: Boolean(env.REDIS_URL),
  };
}

export async function createPostgresPool(env = process.env) {
  if (!env.DATABASE_URL) return null;
  const { default: pg } = await import('pg');
  return new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: Number(env.PG_POOL_MAX || 10),
    ssl: env.PGSSLMODE === 'require' ? { rejectUnauthorized: false } : undefined,
  });
}

export async function createRedisClient(env = process.env) {
  if (!env.REDIS_URL) return null;
  const { createClient } = await import('redis');
  const client = createClient({ url: env.REDIS_URL });
  client.on('error', () => {});
  await client.connect();
  return client;
}

export function sqliteTypeToPostgres(type = '') {
  const upper = String(type).toUpperCase();
  if (upper.includes('INT')) return 'BIGINT';
  if (upper.includes('REAL') || upper.includes('FLOA') || upper.includes('DOUB')) return 'DOUBLE PRECISION';
  if (upper.includes('BLOB')) return 'BYTEA';
  return 'TEXT';
}

export function quoteIdent(name) {
  return `"${String(name).replaceAll('"', '""')}"`;
}

export async function migrateSqliteToPostgres({ sqliteDb, pgClient, tables = null, batchSize = 500, log = () => {} }) {
  const tableRows = sqliteDb.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).all();
  const selected = tables?.length ? tableRows.filter((row) => tables.includes(row.name)) : tableRows;
  const summary = {};
  await pgClient.query('BEGIN');
  try {
    for (const { name } of selected) {
      const columns = sqliteDb.prepare(`PRAGMA table_info(${quoteIdent(name)})`).all();
      if (!columns.length) continue;
      const definitions = columns.map((column) => {
        const pk = column.pk ? ' PRIMARY KEY' : '';
        return `${quoteIdent(column.name)} ${sqliteTypeToPostgres(column.type)}${pk}`;
      });
      await pgClient.query(`CREATE TABLE IF NOT EXISTS ${quoteIdent(name)} (${definitions.join(', ')})`);
      const columnNames = columns.map((column) => column.name);
      const placeholders = columnNames.map((_, index) => `$${index + 1}`).join(', ');
      const insert = `INSERT INTO ${quoteIdent(name)} (${columnNames.map(quoteIdent).join(', ')})
        VALUES (${placeholders}) ON CONFLICT DO NOTHING`;
      let offset = 0;
      let copied = 0;
      for (;;) {
        const rows = sqliteDb.prepare(`SELECT * FROM ${quoteIdent(name)} LIMIT ? OFFSET ?`).all(batchSize, offset);
        if (!rows.length) break;
        for (const row of rows) {
          await pgClient.query(insert, columnNames.map((column) => row[column] ?? null));
          copied += 1;
        }
        offset += rows.length;
        if (rows.length < batchSize) break;
      }
      summary[name] = copied;
      log(`${name}: ${copied}`);
    }
    await pgClient.query('COMMIT');
  } catch (error) {
    await pgClient.query('ROLLBACK');
    throw error;
  }
  return summary;
}
