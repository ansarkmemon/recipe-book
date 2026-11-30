import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

export type Db = NodePgDatabase;

export function createDb(databaseUrl: string): { pool: pg.Pool; db: Db } {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  return { pool, db: drizzle(pool) };
}
