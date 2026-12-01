import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;

export function createDb(databaseUrl: string): { pool: pg.Pool; db: Db } {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  // An idle client erroring (e.g. Postgres restart) would otherwise crash the process.
  pool.on('error', (err) => console.error('pg pool error', err));
  return { pool, db: drizzle(pool, { schema }) };
}
