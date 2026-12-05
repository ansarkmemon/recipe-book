import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import type { Config } from '../src/config.js';
import { buildApp } from '../src/app.js';
import { createBoss } from '../src/jobs/queue.js';
import { createMemoryStorage } from '../src/storage/storage.js';
import { testConfig } from './helpers/config.js';
import { testDb, truncateAll } from './helpers/db.js';
import { JPEG, PDF, PNG } from './helpers/fixtures.js';
import { multipartBody, type MultipartFile } from './helpers/multipart.js';

const { pool, db } = testDb();
let boss: PgBoss;
let app: FastifyInstance;
let storage: ReturnType<typeof createMemoryStorage>;

async function start(overrides: Partial<Config> = {}, store = createMemoryStorage()) {
  await app?.close();
  storage = store;
  app = await buildApp({ config: testConfig(overrides), db, pool, boss, storage });
}

beforeAll(async () => {
  boss = await createBoss(testConfig().databaseUrl, {
    extractorTimeoutMs: testConfig().extractorTimeoutMs,
    retryDelaySeconds: 0,
  });
});

beforeEach(async () => {
  await truncateAll(pool);
  await start();
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await pool.end();
});

async function seedRecipe(withScreenshot = true): Promise<{ id: string; shotUrl: string | null }> {
  let uploadId: string | null = null;
  if (withScreenshot) {
    uploadId = randomUUID();
    await pool.query(`INSERT INTO uploads (id, status) VALUES ($1, 'succeeded')`, [uploadId]);
    await pool.query(
      `INSERT INTO screenshots (upload_id, position, storage_key, content_type, size_bytes)
       VALUES ($1, 0, $2, 'image/png', 10)`,
      [uploadId, `uploads/${uploadId}/0.png`],
    );
  }
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO recipes (title, upload_id, ingredient_groups, steps, notes, warnings, updated_at)
     VALUES ('Pasta', $1, '[]', '[]', '[]', '[]', now() - interval '1 hour') RETURNING id`,
    [uploadId],
  );
  return { id: rows[0]!.id, shotUrl: uploadId ? `memory://uploads/${uploadId}/0.png` : null };
}

async function putCover(
  id: string,
  files: MultipartFile[] = [{ data: PNG, filename: 'c.png' }],
  opts: { field?: string; fields?: Record<string, string> } = {},
) {
  const { payload, headers } = await multipartBody(files, opts.fields ?? {}, opts.field ?? 'file');
  return app.inject({ method: 'PUT', url: `/v1/recipes/${id}/cover`, payload, headers });
}

const coverKeys = () => storage.keys().filter((k) => k.startsWith('covers/'));

test('PUT cover stores object and returns detail', async () => {
  const { id } = await seedRecipe();
  const before = (await app.inject({ method: 'GET', url: `/v1/recipes/${id}` })).json();
  const res = await putCover(id);
  expect(res.statusCode).toBe(200);
  const body = res.json();
  expect(body.cover.source).toBe('uploaded');
  expect(body.thumbnailUrl).toBe(body.cover.url);
  expect(body.edited).toBe(true);
  expect(Date.parse(body.updatedAt)).toBeGreaterThan(Date.parse(before.updatedAt));
  expect(coverKeys()).toHaveLength(1);
  expect(coverKeys()[0]).toMatch(new RegExp(`^covers/${id}/[0-9a-f-]{36}\\.png$`));
  expect(body.cover.url).toBe(`memory://${coverKeys()[0]}`);
});

test('PUT cover twice replaces', async () => {
  const { id } = await seedRecipe();
  await putCover(id);
  const [first] = coverKeys();
  const res = await putCover(id, [{ data: JPEG, filename: 'c.jpg', contentType: 'image/jpeg' }]);
  expect(res.statusCode).toBe(200);
  expect(coverKeys()).toHaveLength(1);
  expect(coverKeys()[0]).not.toBe(first);
  expect(coverKeys()[0]).toMatch(/\.jpg$/);
});

test('DELETE cover falls back and removes object', async () => {
  const { id, shotUrl } = await seedRecipe();
  await putCover(id);
  const res = await app.inject({ method: 'DELETE', url: `/v1/recipes/${id}/cover` });
  expect(res.statusCode).toBe(200);
  expect(res.json().cover).toBeNull();
  expect(res.json().thumbnailUrl).toBe(shotUrl);
  expect(coverKeys()).toHaveLength(0);
  const again = await app.inject({ method: 'DELETE', url: `/v1/recipes/${id}/cover` });
  expect(again.statusCode).toBe(200);
  expect(again.json().cover).toBeNull();
});

test('DELETE cover when there is none leaves updatedAt alone', async () => {
  const { id } = await seedRecipe();
  const before = (await app.inject({ method: 'GET', url: `/v1/recipes/${id}` })).json();
  const res = await app.inject({ method: 'DELETE', url: `/v1/recipes/${id}/cover` });
  expect(res.json().updatedAt).toBe(before.updatedAt);
  expect(res.json().edited).toBe(false);
});

test.each([
  ['wrong field name', { field: 'files' }, [{ data: PNG, filename: 'c.png' }], 400, 'validation_error'],
  ['two files', {}, [{ data: PNG, filename: 'a.png' }, { data: PNG, filename: 'b.png' }], 400, 'validation_error'],
  ['extra text field', { fields: { caption: 'x' } }, [{ data: PNG, filename: 'c.png' }], 400, 'validation_error'],
  ['no file', {}, [], 400, 'validation_error'],
  ['text bytes', {}, [{ data: Buffer.from('hello'), filename: 'c.png' }], 415, 'unsupported_image_type'],
  ['pdf bytes', {}, [{ data: PDF, filename: 'c.pdf', contentType: 'application/pdf' }], 415, 'unsupported_image_type'],
] as const)('PUT cover rejects %s', async (_name, opts, files, status, code) => {
  const { id } = await seedRecipe();
  const res = await putCover(id, [...files], opts);
  expect(res.statusCode).toBe(status);
  expect(res.json().error.code).toBe(code);
  expect(coverKeys()).toHaveLength(0);
});

test('PUT cover non-multipart body -> 400 validation_error', async () => {
  const { id } = await seedRecipe();
  const res = await app.inject({ method: 'PUT', url: `/v1/recipes/${id}/cover`, payload: { a: 1 } });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.code).toBe('validation_error');
});

test('PUT cover oversize -> 413 cover_too_large', async () => {
  await start({ maxScreenshotBytes: 100 });
  const { id } = await seedRecipe();
  const res = await putCover(id, [{ data: Buffer.concat([PNG, Buffer.alloc(200)]), filename: 'c.png' }]);
  expect(res.statusCode).toBe(413);
  expect(res.json().error.code).toBe('cover_too_large');
  expect(coverKeys()).toHaveLength(0);
});

test('PUT/DELETE cover unknown or malformed id -> 404', async () => {
  for (const bad of [randomUUID(), 'nope']) {
    const put = await putCover(bad);
    expect(put.statusCode).toBe(404);
    expect(put.json().error.code).toBe('not_found');
    const del = await app.inject({ method: 'DELETE', url: `/v1/recipes/${bad}/cover` });
    expect(del.statusCode).toBe(404);
  }
  expect(coverKeys()).toHaveLength(0);
});

test('PUT cover on a recipe deleted mid-request -> 404, object cleaned up', async () => {
  const inner = createMemoryStorage();
  let victim = '';
  await start({}, {
    ...inner,
    async put(key, data, type) {
      await pool.query('DELETE FROM recipes WHERE id = $1', [victim]);
      return inner.put(key, data, type);
    },
  });
  victim = (await seedRecipe()).id;
  const res = await putCover(victim);
  expect(res.statusCode).toBe(404);
  expect(coverKeys()).toHaveLength(0);
});
