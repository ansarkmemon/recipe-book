import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import { createBoss, EXTRACT_QUEUE } from '../src/jobs/queue.js';
import { createMemoryStorage, type ScreenshotStorage } from '../src/storage/storage.js';
import { testConfig } from './helpers/config.js';
import { testDb, truncateAll } from './helpers/db.js';
import { JPEG, PDF, PNG, WEBP } from './helpers/fixtures.js';
import { multipartBody, type MultipartFile } from './helpers/multipart.js';

const { pool, db } = testDb();
let boss: PgBoss;
let app: FastifyInstance | undefined;
let storage: ReturnType<typeof createMemoryStorage>;

beforeAll(async () => {
  boss = await createBoss(testConfig().databaseUrl, {
    extractorTimeoutMs: testConfig().extractorTimeoutMs,
    retryDelaySeconds: 0,
  });
});

beforeEach(async () => {
  await truncateAll(pool);
  storage = createMemoryStorage();
});

afterEach(async () => {
  await app?.close();
  app = undefined;
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await pool.end();
});

async function makeApp(
  overrides: Partial<Config> = {},
  store: ScreenshotStorage = storage,
): Promise<FastifyInstance> {
  app = await buildApp({ config: testConfig(overrides), db, pool, boss, storage: store });
  return app;
}

async function post(a: FastifyInstance, files: MultipartFile[], fields: Record<string, string> = {}) {
  const { payload, headers } = await multipartBody(files, fields);
  return a.inject({ method: 'POST', url: '/v1/uploads', payload, headers });
}

async function uploadCount(): Promise<number> {
  const { rows } = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM uploads');
  return rows[0]!.n;
}

test('2 PNGs -> 202 pending upload, stored screenshots and one extract job', async () => {
  const a = await makeApp();
  const res = await post(a, [
    { data: PNG, filename: 'first.png' },
    { data: JPEG, filename: 'second.jpg', contentType: 'image/jpeg' },
  ]);

  expect(res.statusCode).toBe(202);
  const body = res.json();
  expect(body).toEqual({
    id: expect.any(String),
    status: 'pending',
    failureCode: null,
    noRecipeReason: null,
    warnings: [],
    attempts: 0,
    createdAt: expect.any(String),
    updatedAt: expect.any(String),
    screenshots: [
      { id: expect.any(String), position: 0, url: `memory://uploads/${body.id}/0.png` },
      { id: expect.any(String), position: 1, url: `memory://uploads/${body.id}/1.jpg` },
    ],
    recipeIds: [],
  });
  expect(new Date(body.createdAt).toISOString()).toBe(body.createdAt);

  expect(storage.keys().sort()).toEqual([`uploads/${body.id}/0.png`, `uploads/${body.id}/1.jpg`]);
  expect(await storage.get(`uploads/${body.id}/0.png`)).toEqual(PNG);

  const { rows } = await pool.query(
    'SELECT position, storage_key, content_type, size_bytes FROM screenshots WHERE upload_id = $1 ORDER BY position',
    [body.id],
  );
  expect(rows).toEqual([
    { position: 0, storage_key: `uploads/${body.id}/0.png`, content_type: 'image/png', size_bytes: PNG.length },
    { position: 1, storage_key: `uploads/${body.id}/1.jpg`, content_type: 'image/jpeg', size_bytes: JPEG.length },
  ]);

  const jobs = await boss.fetch<{ uploadId: string }>(EXTRACT_QUEUE, { batchSize: 10 });
  expect(jobs).toHaveLength(1);
  expect(jobs[0]!.data.uploadId).toBe(body.id);
});

test('stores the detected content type, not the client-declared one', async () => {
  const a = await makeApp();
  const res = await post(a, [{ data: WEBP, filename: 'pic.png', contentType: 'image/png' }]);
  expect(res.statusCode).toBe(202);
  const { rows } = await pool.query('SELECT storage_key, content_type FROM screenshots');
  expect(rows).toEqual([
    { storage_key: `uploads/${res.json().id}/0.webp`, content_type: 'image/webp' },
  ]);
});

test('0 files -> 422 invalid_screenshot_count', async () => {
  const a = await makeApp();
  const res = await post(a, []);
  expect(res.statusCode).toBe(422);
  expect(res.json()).toEqual({
    error: { code: 'invalid_screenshot_count', message: expect.any(String), details: { max: 5 } },
  });
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
});

test('6 files with maxScreenshots 5 -> 422 invalid_screenshot_count', async () => {
  const a = await makeApp({ maxScreenshots: 5 });
  const files = Array.from({ length: 6 }, (_, i) => ({ data: PNG, filename: `${i}.png` }));
  const res = await post(a, files);
  expect(res.statusCode).toBe(422);
  expect(res.json().error).toMatchObject({ code: 'invalid_screenshot_count', details: { max: 5 } });
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
});

test('far too many files (beyond multipart files limit) -> 422 invalid_screenshot_count', async () => {
  const a = await makeApp({ maxScreenshots: 2 });
  const files = Array.from({ length: 6 }, (_, i) => ({ data: PNG, filename: `${i}.png` }));
  const res = await post(a, files);
  expect(res.statusCode).toBe(422);
  expect(res.json().error).toMatchObject({ code: 'invalid_screenshot_count', details: { max: 2 } });
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
});

test('PDF bytes declared as image/png -> 415 unsupported_image_type', async () => {
  const a = await makeApp();
  const res = await post(a, [
    { data: PNG, filename: 'ok.png' },
    { data: PDF, filename: 'doc.png', contentType: 'image/png' },
  ]);
  expect(res.statusCode).toBe(415);
  expect(res.json()).toEqual({
    error: {
      code: 'unsupported_image_type',
      message: expect.any(String),
      details: { filename: 'doc.png' },
    },
  });
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
});

test('HEIC-like random bytes -> 415', async () => {
  const a = await makeApp();
  const heic = Buffer.concat([Buffer.from('\0\0\0\x18ftypheic', 'latin1'), randomBytes(64)]);
  const res = await post(a, [{ data: heic, filename: 'IMG_0001.heic', contentType: 'image/heic' }]);
  expect(res.statusCode).toBe(415);
  expect(res.json().error).toMatchObject({
    code: 'unsupported_image_type',
    details: { filename: 'IMG_0001.heic' },
  });
  expect(await uploadCount()).toBe(0);
});

test('file larger than maxScreenshotBytes -> 413 screenshot_too_large', async () => {
  const a = await makeApp({ maxScreenshotBytes: 1024 });
  const big = Buffer.concat([PNG, Buffer.alloc(2048)]);
  const res = await post(a, [
    { data: PNG, filename: 'small.png' },
    { data: big, filename: 'big.png' },
  ]);
  expect(res.statusCode).toBe(413);
  expect(res.json()).toEqual({
    error: {
      code: 'screenshot_too_large',
      message: expect.any(String),
      details: { filename: 'big.png' },
    },
  });
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
});

test('non-file field -> 400 validation_error', async () => {
  const a = await makeApp();
  const res = await post(a, [{ data: PNG, filename: 'a.png' }], { foo: 'bar' });
  expect(res.statusCode).toBe(400);
  expect(res.json().error).toMatchObject({ code: 'validation_error' });
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
});

test('file under a field other than "files" -> 400 validation_error', async () => {
  const a = await makeApp();
  const { payload, headers } = await multipartBody([{ data: PNG, filename: 'a.png' }], {}, 'image');
  const res = await a.inject({ method: 'POST', url: '/v1/uploads', payload, headers });
  expect(res.statusCode).toBe(400);
  expect(res.json().error).toMatchObject({ code: 'validation_error' });
  expect(await uploadCount()).toBe(0);
});

test('non-multipart body -> 400 validation_error', async () => {
  const a = await makeApp();
  const res = await a.inject({ method: 'POST', url: '/v1/uploads', payload: { files: [] } });
  expect(res.statusCode).toBe(400);
  expect(res.json().error).toMatchObject({ code: 'validation_error' });
});

test.each([
  ['missing boundary', 'multipart/form-data', 'x'],
  [
    'truncated body',
    'multipart/form-data; boundary=abc',
    '--abc\r\nContent-Disposition: form-data; name="files"; filename="a.png"\r\n\r\npartial',
  ],
])('malformed multipart (%s) -> 400 validation_error', async (_name, contentType, payload) => {
  const a = await makeApp();
  const res = await a.inject({
    method: 'POST',
    url: '/v1/uploads',
    headers: { 'content-type': contentType },
    payload,
  });
  expect(res.statusCode).toBe(400);
  expect(res.json().error).toMatchObject({ code: 'validation_error' });
  expect(await uploadCount()).toBe(0);
});

test('storage failure on 2nd file -> 500, no upload row, 1st object deleted', async () => {
  let puts = 0;
  const failing: ScreenshotStorage = {
    ...storage,
    async put(key, data, contentType) {
      puts += 1;
      if (puts === 2) throw new Error('S3 down');
      await storage.put(key, data, contentType);
    },
  };
  const a = await makeApp({}, failing);
  const res = await post(a, [
    { data: PNG, filename: 'a.png' },
    { data: PNG, filename: 'b.png' },
  ]);
  expect(res.statusCode).toBe(500);
  expect(res.json()).toEqual({ error: { code: 'internal_error', message: expect.any(String) } });
  expect(puts).toBe(2);
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
  expect(await boss.fetch(EXTRACT_QUEUE)).toEqual([]);
});

test('DB failure after storing -> 500, objects deleted, no job', async () => {
  const a = await makeApp();
  await pool.query('ALTER TABLE screenshots ADD CONSTRAINT t6_fail CHECK (position < 0)');
  try {
    const res = await post(a, [{ data: PNG, filename: 'a.png' }]);
    expect(res.statusCode).toBe(500);
  } finally {
    await pool.query('ALTER TABLE screenshots DROP CONSTRAINT t6_fail');
  }
  expect(storage.keys()).toEqual([]);
  expect(await uploadCount()).toBe(0);
  expect(await boss.fetch(EXTRACT_QUEUE)).toEqual([]);
});
