import pg from 'pg';
import { config } from './config.js';

// Return COUNT(*) / SUM() (int8 / numeric) as JS numbers; values here are small.
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

function sslOption() {
  if (config.databaseSsl === 'true') return { rejectUnauthorized: false };
  if (config.databaseSsl === 'false') return false;
  // Render's *internal* URL has a bare hostname (dpg-xxxx-a) and needs no TLS.
  // External hosts (dpg-xxxx-a.frankfurt-postgres.render.com, Neon, ...) do.
  const host = new URL(config.databaseUrl).hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  return host.includes('.') && !isLocal ? { rejectUnauthorized: false } : false;
}

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: sslOption(),
  max: config.poolMax,
});

pool.on('error', (err) => {
  console.error('[db] idle client error', err);
});

export function query(text, params) {
  return pool.query(text, params);
}

export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
