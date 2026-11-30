import type pg from 'pg';
import { createDb } from '../../src/db/client.js';
import { testConfig } from './config.js';

export function testDb() {
  return createDb(testConfig().databaseUrl);
}

/** Truncates app tables (cascading to screenshots, identities) and pg-boss jobs if present. */
export async function truncateAll(pool: pg.Pool): Promise<void> {
  await pool.query('TRUNCATE users, uploads, recipes RESTART IDENTITY CASCADE');
  const { rows } = await pool.query<{ t: string | null }>(`SELECT to_regclass('pgboss.job') AS t`);
  if (rows[0]?.t) await pool.query('TRUNCATE pgboss.job CASCADE');
}
