import { pathToFileURL } from 'node:url';
import type { PgBoss } from 'pg-boss';
import { loadConfig, type Config } from './config.js';
import { createDb, type Db } from './db/client.js';
import { createExtractorClient, type ExtractorClient } from './extractor/client.js';
import { createBoss, EXTRACT_QUEUE, SWEEP_QUEUE, type ExtractJobData } from './jobs/queue.js';
import { createS3Storage } from './storage/s3.js';
import type { ScreenshotStorage } from './storage/storage.js';
import { processExtraction } from './uploads/process-extraction.js';
import { sweepStalledUploads } from './uploads/sweeper.js';

export interface WorkerDeps {
  config: Config;
  db: Db;
  boss: PgBoss;
  storage: ScreenshotStorage;
  extractor: ExtractorClient;
  /** Queue polling interval; defaults to pg-boss's (2s). Tests lower it. */
  pollingIntervalSeconds?: number;
}

export async function startWorker(deps: WorkerDeps): Promise<void> {
  const { db, boss, storage, extractor, pollingIntervalSeconds } = deps;
  // pg-boss rejects an explicit `undefined`, so only pass the key when set.
  const polling: { pollingIntervalSeconds?: number } =
    pollingIntervalSeconds !== undefined ? { pollingIntervalSeconds } : {};

  await boss.work(
    EXTRACT_QUEUE,
    { ...polling, includeMetadata: true, localConcurrency: 3 },
    async ([job]) => {
      if (!job) return;
      await processExtraction(
        { db, storage, extractor, log: console },
        { data: job.data as ExtractJobData, retryCount: job.retryCount, retryLimit: job.retryLimit },
      );
    },
  );

  await boss.schedule(SWEEP_QUEUE, '*/5 * * * *');
  await boss.work(SWEEP_QUEUE, polling, async () => {
    const swept = await sweepStalledUploads(db);
    if (swept > 0) console.warn(`sweep-stalled-uploads: marked ${swept} upload(s) as stalled`);
  });
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const { pool, db } = createDb(config.databaseUrl);
  const storage = createS3Storage(config.s3);
  await storage.ensureBucket();
  const boss = await createBoss(config.databaseUrl, {
    extractorTimeoutMs: config.extractorTimeoutMs,
  });
  const extractor = createExtractorClient({
    baseUrl: config.extractorUrl,
    timeoutMs: config.extractorTimeoutMs,
  });

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    let code = 0;
    try {
      // Let in-flight extractor calls (<= EXTRACTOR_TIMEOUT_MS) finish; keep compose's
      // stop_grace_period above this.
      await boss.stop({ timeout: config.extractorTimeoutMs + 5_000 });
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

  await startWorker({ config, db, boss, storage, extractor });
  console.info('worker started');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
