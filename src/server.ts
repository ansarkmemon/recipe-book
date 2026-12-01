import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/client.js';
import { createBoss } from './jobs/queue.js';
import { createS3Storage } from './storage/s3.js';

const config = loadConfig(process.env);
const { pool, db } = createDb(config.databaseUrl);
const storage = createS3Storage(config.s3);
await storage.ensureBucket();
const boss = await createBoss(config.databaseUrl, { extractorTimeoutMs: config.extractorTimeoutMs });
const app = await buildApp({ config, db, pool, boss, storage });

let stopping = false;
const shutdown = async () => {
  if (stopping) return;
  stopping = true;
  let code = 0;
  try {
    await app.close();
    await boss.stop();
    await pool.end();
  } catch (err) {
    console.error('shutdown error', err);
    code = 1;
  } finally {
    process.exit(code);
  }
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ host: '0.0.0.0', port: config.port });
