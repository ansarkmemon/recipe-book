import { sql } from 'drizzle-orm';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { uploads } from '../src/db/schema.js';
import { sweepStalledUploads } from '../src/uploads/sweeper.js';
import { createBoss, EXTRACT_QUEUE } from '../src/jobs/queue.js';
import { testConfig } from './helpers/config.js';
import { testDb, truncateAll } from './helpers/db.js';

const { pool, db } = testDb();
const NOW = new Date('2026-01-01T12:00:00Z');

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

async function seed(status: 'pending' | 'processing' | 'failed' | 'succeeded', minutesAgo: number) {
  const updatedAt = new Date(NOW.getTime() - minutesAgo * 60_000);
  const [u] = await db.insert(uploads).values({ status, updatedAt }).returning();
  return u!.id;
}

async function row(id: string) {
  const { rows } = await pool.query<{ status: string; failure_code: string | null; updated_at: Date }>(
    'SELECT status, failure_code, updated_at FROM uploads WHERE id = $1',
    [id],
  );
  return rows[0]!;
}

test('marks only pending/processing uploads older than 15 minutes as failed/stalled', async () => {
  const stalledPending = await seed('pending', 16);
  const stalledProcessing = await seed('processing', 16);
  const fresh = await seed('processing', 5);
  const failed = await seed('failed', 60);
  const succeeded = await seed('succeeded', 60);

  expect(await sweepStalledUploads(db, NOW)).toBe(2);

  expect(await row(stalledPending)).toMatchObject({ status: 'failed', failure_code: 'stalled' });
  expect(await row(stalledProcessing)).toMatchObject({ status: 'failed', failure_code: 'stalled' });
  expect(await row(fresh)).toMatchObject({ status: 'processing', failure_code: null });
  expect(await row(failed)).toMatchObject({ status: 'failed', failure_code: null });
  expect(await row(succeeded)).toMatchObject({ status: 'succeeded', failure_code: null });

  const { rows } = await pool.query<{ fresh: boolean }>(
    'SELECT updated_at > now() - interval \'1 minute\' AS fresh FROM uploads WHERE id = $1',
    [stalledPending],
  );
  expect(rows[0]!.fresh).toBe(true);
});

test('returns 0 when nothing is stalled', async () => {
  await seed('processing', 1);
  expect(await sweepStalledUploads(db, NOW)).toBe(0);
});

async function enqueue(uploadId: string): Promise<string> {
  const id = await boss.send(EXTRACT_QUEUE, { uploadId });
  return id!;
}

test('does not sweep a stale upload whose extract job is still queued', async () => {
  const id = await seed('pending', 60);
  await enqueue(id);
  expect(await sweepStalledUploads(db, NOW)).toBe(0);
  expect(await row(id)).toMatchObject({ status: 'pending', failure_code: null });
});

test.each(['retry', 'active'])('does not sweep a stale upload whose job is %s', async (state) => {
  const id = await seed('processing', 60);
  const jobId = await enqueue(id);
  await pool.query(`UPDATE pgboss.job SET state = $1::pgboss.job_state WHERE id = $2`, [state, jobId]);
  expect(await sweepStalledUploads(db, NOW)).toBe(0);
});

test.each(['completed', 'failed', 'cancelled'])('sweeps a stale upload whose job is %s', async (state) => {
  const id = await seed('processing', 60);
  const jobId = await enqueue(id);
  await pool.query(`UPDATE pgboss.job SET state = $1::pgboss.job_state WHERE id = $2`, [state, jobId]);
  expect(await sweepStalledUploads(db, NOW)).toBe(1);
  expect(await row(id)).toMatchObject({ status: 'failed', failure_code: 'stalled' });
});
