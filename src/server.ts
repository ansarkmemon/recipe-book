import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/client.js';

const config = loadConfig(process.env);
const { pool, db } = createDb(config.databaseUrl);
const app = await buildApp({ config, db, pool });

process.on('SIGTERM', async () => {
  await app.close();
  await pool.end();
  process.exit(0);
});

await app.listen({ host: '0.0.0.0', port: config.port });
