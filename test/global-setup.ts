import pg from 'pg';
import { runMigrations } from '../src/migrate.js';
import { testConfig } from './helpers/config.js';

export default async function setup(): Promise<void> {
  const url = new URL(testConfig().databaseUrl);
  const dbName = url.pathname.slice(1);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (!rowCount) await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
  } finally {
    await client.end();
  }
  await runMigrations(testConfig().databaseUrl);
}
