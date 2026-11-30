import type pg from 'pg';
import { createDb } from '../../src/db/client.js';
import { testConfig } from './config.js';

export function testDb() {
  return createDb(testConfig().databaseUrl);
}

/** Truncates every table in the public schema. */
export async function truncateAll(pool: pg.Pool): Promise<void> {
  const { rows } = await pool.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`,
  );
  if (rows.length === 0) return;
  const names = rows.map((r) => `"${r.tablename}"`).join(', ');
  await pool.query(`TRUNCATE ${names} RESTART IDENTITY CASCADE`);
}

