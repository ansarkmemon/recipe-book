import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { createBoss, enqueueExtraction, EXTRACT_QUEUE, SWEEP_QUEUE } from '../src/jobs/queue.js';
import { testConfig } from './helpers/config.js';
import { testDb, truncateAll } from './helpers/db.js';

const { pool } = testDb();
let boss: PgBoss;

beforeAll(async () => {
  boss = await createBoss(testConfig().databaseUrl, {
    extractorTimeoutMs: testConfig().extractorTimeoutMs,
    retryDelaySeconds: 0,
  });
});

beforeEach(async () => {
  await truncateAll(pool);
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await pool.end();
});

test('creates queues with the extraction retry policy', async () => {
  const q = await boss.getQueue(EXTRACT_QUEUE);
  expect(q).toMatchObject({ retryLimit: 2, retryBackoff: true, expireInSeconds: 180, retryDelay: 0 });
  expect(await boss.getQueue(SWEEP_QUEUE)).not.toBeNull();
});

test('enqueueExtraction without a client sends immediately', async () => {
  await enqueueExtraction(boss, 'u-1');
  const jobs = await boss.fetch<{ uploadId: string }>(EXTRACT_QUEUE);
  expect(jobs.map((j) => j.data)).toEqual([{ uploadId: 'u-1' }]);
});

test('enqueueExtraction with a client joins the caller transaction', async () => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await enqueueExtraction(boss, 'rolled-back', client);
    await client.query('ROLLBACK');

    await client.query('BEGIN');
    await enqueueExtraction(boss, 'committed', client);
    // Not visible outside the transaction until COMMIT.
    expect(await boss.fetch(EXTRACT_QUEUE)).toEqual([]);
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  const jobs = await boss.fetch<{ uploadId: string }>(EXTRACT_QUEUE, { batchSize: 10 });
  expect(jobs.map((j) => j.data)).toEqual([{ uploadId: 'committed' }]);
});
