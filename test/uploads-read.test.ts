import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { buildApp } from '../src/app.js';
import { createBoss, EXTRACT_QUEUE } from '../src/jobs/queue.js';
import { createMemoryStorage } from '../src/storage/storage.js';
import { testConfig } from './helpers/config.js';
import { testDb, truncateAll } from './helpers/db.js';

const { pool, db } = testDb();
let boss: PgBoss;
let app: FastifyInstance;

beforeAll(async () => {
  boss = await createBoss(testConfig().databaseUrl, {
    extractorTimeoutMs: testConfig().extractorTimeoutMs,
    retryDelaySeconds: 0,
  });
});

beforeEach(async () => {
  await truncateAll(pool);
  app = await buildApp({
    config: testConfig(),
    db,
    pool,
    boss,
    storage: createMemoryStorage(),
  });
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await pool.end();
});

async function seedUpload(
  opts: { status?: string; createdAt?: string; failureCode?: string; noRecipeReason?: string } = {},
): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `INSERT INTO uploads (id, status, failure_code, no_recipe_reason, attempts, created_at)
     VALUES ($1, $2, $3, $4, 1, COALESCE($5::timestamptz, now()))`,
    [id, opts.status ?? 'pending', opts.failureCode ?? null, opts.noRecipeReason ?? null, opts.createdAt ?? null],
  );
  return id;
}

async function seedScreenshot(uploadId: string, position: number): Promise<void> {
  await pool.query(
    `INSERT INTO screenshots (upload_id, position, storage_key, content_type, size_bytes)
     VALUES ($1, $2, $3, 'image/png', 10)`,
    [uploadId, position, `uploads/${uploadId}/${position}.png`],
  );
}

test('GET /v1/uploads/:id returns ordered screenshots with urls and recipeIds', async () => {
  const id = await seedUpload({ status: 'succeeded' });
  await seedScreenshot(id, 1);
  await seedScreenshot(id, 0);
  const { rows } = await pool.query<{ id: string; upload_id: string | null }>(
    `INSERT INTO recipes (upload_id, ingredient_groups, steps, notes, warnings)
     VALUES ($1, '[]', '[]', '[]', '[]'), (NULL, '[]', '[]', '[]', '[]') RETURNING id, upload_id`,
    [id],
  );
  const mine = rows.filter((r) => r.upload_id === id).map((r) => r.id);
  expect(mine).toHaveLength(1);

  const res = await app.inject({ method: 'GET', url: `/v1/uploads/${id}` });
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body.id).toBe(id);
  expect(body.status).toBe('succeeded');
  expect(body.screenshots.map((s: { position: number; url: string }) => [s.position, s.url])).toEqual([
    [0, `memory://uploads/${id}/0.png`],
    [1, `memory://uploads/${id}/1.png`],
  ]);
  expect(body.recipeIds).toEqual(mine);
});

test.each(['not-a-uuid', randomUUID()])('GET /v1/uploads/%s -> 404 not_found', async (id) => {
  const res = await app.inject({ method: 'GET', url: `/v1/uploads/${id}` });
  expect(res.statusCode).toBe(404);
  expect(res.json().error.code).toBe('not_found');
});

test('list: 25 uploads paginate 10/10/5, newest first, no duplicates, microsecond-safe', async () => {
  // Rows 0-9 share one created_at; rows 10-24 differ only in microseconds. Millisecond
  // truncation in the cursor would skip or repeat rows at page boundaries.
  for (let i = 0; i < 25; i++) {
    const ts = i < 10 ? '2026-01-01 00:00:00.123000+00' : `2026-01-01 00:00:00.123${String(i).padStart(3, '0')}+00`;
    await seedUpload({ createdAt: ts });
  }
  const { rows } = await pool.query<{ id: string }>(
    'SELECT id FROM uploads ORDER BY created_at DESC, id DESC',
  );
  const expected = rows.map((r) => r.id);

  const seen: string[] = [];
  const sizes: number[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const qs: string = `limit=10${cursor ? `&cursor=${cursor}` : ''}`;
    const res = await app.inject({ method: 'GET', url: `/v1/uploads?${qs}` });
    expect(res.statusCode).toBe(200);
    const body: { items: { id: string }[]; nextCursor: string | null } = res.json();
    sizes.push(body.items.length);
    seen.push(...body.items.map((i) => i.id));
    cursor = body.nextCursor;
    if (!cursor) break;
  }
  expect(sizes).toEqual([10, 10, 5]);
  expect(cursor).toBeNull();
  expect(seen).toEqual(expected);
  expect(new Set(seen).size).toBe(25);
});

test('list: bad cursor -> 400 invalid_cursor, bad limit -> 400 validation_error', async () => {
  let res = await app.inject({ method: 'GET', url: '/v1/uploads?cursor=garbage' });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.code).toBe('invalid_cursor');
  res = await app.inject({ method: 'GET', url: '/v1/uploads?limit=abc' });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.code).toBe('validation_error');
});

test('list: cursor with a bad timezone name -> 400 invalid_cursor (not 500)', async () => {
  const cursor = Buffer.from(
    JSON.stringify({ createdAt: '2024-01-01 00:00 Foo/Bar', id: randomUUID() }),
  ).toString('base64url');
  const res = await app.inject({ method: 'GET', url: `/v1/uploads?cursor=${cursor}` });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.code).toBe('invalid_cursor');
});

test('list: cursor with an unparseable timestamp -> 400 invalid_cursor', async () => {
  const cursor = Buffer.from(JSON.stringify({ createdAt: 'nonsense', id: randomUUID() })).toString('base64url');
  const res = await app.inject({ method: 'GET', url: `/v1/uploads?cursor=${cursor}` });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.code).toBe('invalid_cursor');
});

test.each(['failed', 'no_recipe'])('retry from %s -> 202 pending, cleared, job enqueued', async (status) => {
  const id = await seedUpload({ status, failureCode: 'x', noRecipeReason: 'y' });
  const res = await app.inject({ method: 'POST', url: `/v1/uploads/${id}/retry` });
  expect(res.statusCode).toBe(202);
  expect(res.json()).toMatchObject({
    id,
    status: 'pending',
    failureCode: null,
    noRecipeReason: null,
    attempts: 1,
  });
  const { rows } = await pool.query(
    'SELECT status, failure_code, no_recipe_reason FROM uploads WHERE id = $1',
    [id],
  );
  expect(rows).toEqual([{ status: 'pending', failure_code: null, no_recipe_reason: null }]);
  const jobs = await boss.fetch<{ uploadId: string }>(EXTRACT_QUEUE, { batchSize: 10 });
  expect(jobs.map((j) => j.data.uploadId)).toEqual([id]);
});

test.each(['succeeded', 'pending', 'processing'])('retry from %s -> 409 invalid_state, no job', async (status) => {
  const id = await seedUpload({ status });
  const res = await app.inject({ method: 'POST', url: `/v1/uploads/${id}/retry` });
  expect(res.statusCode).toBe(409);
  expect(res.json().error.code).toBe('invalid_state');
  expect(await boss.fetch(EXTRACT_QUEUE)).toEqual([]);
});

test.each(['not-a-uuid', randomUUID()])('retry %s -> 404 not_found', async (id) => {
  const res = await app.inject({ method: 'POST', url: `/v1/uploads/${id}/retry` });
  expect(res.statusCode).toBe(404);
  expect(res.json().error.code).toBe('not_found');
});
