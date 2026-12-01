import type { FastifyInstance } from 'fastify';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { buildApp } from '../src/app.js';
import { createExtractorClient } from '../src/extractor/client.js';
import { createBoss } from '../src/jobs/queue.js';
import { createMemoryStorage } from '../src/storage/storage.js';
import { startWorker } from '../src/worker.js';
import { testConfig } from './helpers/config.js';
import { testDb, truncateAll } from './helpers/db.js';
import { startFakeExtractor, type FakeExtractor } from './helpers/fake-extractor.js';
import { PNG, sampleExtraction } from './helpers/fixtures.js';
import { multipartBody } from './helpers/multipart.js';

const { pool, db } = testDb();
let boss: PgBoss;
let app: FastifyInstance | undefined;
let fake: FakeExtractor | undefined;

beforeAll(async () => {
  boss = await createBoss(testConfig().databaseUrl, {
    extractorTimeoutMs: testConfig().extractorTimeoutMs,
    retryDelaySeconds: 0,
  });
});

beforeEach(async () => {
  await truncateAll(pool);
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  await fake?.close();
  fake = undefined;
  // Stop the workers so nothing polls between tests; boss is restarted by startWorker's work() calls.
  await boss.offWork('extract-upload');
  await boss.offWork('sweep-stalled-uploads');
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await pool.end();
});

async function run(handler: Parameters<typeof startFakeExtractor>[0]) {
  fake = await startFakeExtractor(handler);
  const config = testConfig({ extractorUrl: fake.url });
  const storage = createMemoryStorage();
  const extractor = createExtractorClient({ baseUrl: fake.url, timeoutMs: 5000 });
  await startWorker({ config, db, boss, storage, extractor, pollingIntervalSeconds: 0.5 });
  app = await buildApp({ config, db, pool, boss, storage });
  const { payload, headers } = await multipartBody([{ data: PNG, filename: 'a.png' }]);
  const res = await app.inject({ method: 'POST', url: '/v1/uploads', payload, headers });
  expect(res.statusCode).toBe(202);
  return res.json().id as string;
}

async function waitForTerminal(id: string) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query<{ status: string; failure_code: string | null }>(
      'SELECT status, failure_code FROM uploads WHERE id = $1',
      [id],
    );
    const r = rows[0]!;
    if (r.status !== 'pending' && r.status !== 'processing') return r;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('upload did not reach a terminal status in 10s');
}

test('worker processes an upload end to end', async () => {
  const id = await run(() => ({
    status: 200,
    json: { ...sampleExtraction, recipes: [sampleExtraction.recipes[0]] },
  }));
  expect(await waitForTerminal(id)).toMatchObject({ status: 'succeeded' });
  const { rows } = await pool.query('SELECT 1 FROM recipes WHERE upload_id = $1', [id]);
  expect(rows).toHaveLength(1);
});

test('persistent 502 is retried then recorded as failed', async () => {
  const id = await run(() => ({
    status: 502,
    json: { detail: { code: 'extraction_failed', message: 'boom' } },
  }));
  expect(await waitForTerminal(id)).toEqual({ status: 'failed', failure_code: 'extraction_failed' });
  expect(fake!.calls).toBe(3);
}, 15_000);
