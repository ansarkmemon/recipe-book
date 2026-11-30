import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/client.js';
import { createBoss } from './jobs/queue.js';
import { createS3Storage } from './storage/s3.js';

const config = loadConfig(process.env);
const { pool, db } = createDb(config.databaseUrl);
const storage = createS3Storage(config.s3);
await storage.ensureBucket();
const boss = await createBoss(config.databaseUrl);
const app = await buildApp({ config, db, pool, boss, storage });

process.on('SIGTERM', async () => {
  await app.close();
  await boss.stop();
  await pool.end();
  process.exit(0);
});

await app.listen({ host: '0.0.0.0', port: config.port });
