import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { PgBoss } from 'pg-boss';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { buildApp } from '../src/app.js';
import { createBoss } from '../src/jobs/queue.js';
import { createMemoryStorage } from '../src/storage/storage.js';
import { testConfig } from './helpers/config.js';
import { testDb, truncateAll } from './helpers/db.js';

const { pool, db } = testDb();
let boss: PgBoss;
let app: FastifyInstance;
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
  app = await buildApp({ config: testConfig(), db, pool, boss, storage });
});

afterEach(async () => {
  await app.close();
});

afterAll(async () => {
  await boss.stop({ graceful: false });
  await pool.end();
});

function group(...names: string[]) {
  return [
    {
      name: null,
      ingredients: names.map((name) => ({
        quantity: 1,
        quantity_max: null,
        unit: 'cup',
        name,
        preparation: null,
        original_text: `1 cup ${name}`,
      })),
    },
  ];
}

async function seedRecipe(
  opts: { title?: string | null; ingredients?: string[]; uploadId?: string | null; createdAt?: string } = {},
): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO recipes (title, upload_id, ingredient_groups, steps, notes, warnings, created_at)
     VALUES ($1, $2, $3::jsonb, '["step one"]', '["a note"]', '["a warning"]', COALESCE($4::timestamptz, now()))
     RETURNING id`,
    [
      opts.title === undefined ? 'Some recipe' : opts.title,
      opts.uploadId ?? null,
      JSON.stringify(group(...(opts.ingredients ?? ['flour']))),
      opts.createdAt ?? null,
    ],
  );
  return rows[0]!.id;
}

async function seedUpload(shots = 2): Promise<string> {
  const id = randomUUID();
  await pool.query(`INSERT INTO uploads (id, status) VALUES ($1, 'succeeded')`, [id]);
  for (let p = 0; p < shots; p++) {
    await pool.query(
      `INSERT INTO screenshots (upload_id, position, storage_key, content_type, size_bytes)
       VALUES ($1, $2, $3, 'image/png', 10)`,
      [id, p, `uploads/${id}/${p}.png`],
    );
  }
  return id;
}

async function seedCover(id: string, key = `covers/${id}/${randomUUID()}.jpg`): Promise<string> {
  await storage.put(key, Buffer.from('jpg'), 'image/jpeg');
  await pool.query(`UPDATE recipes SET cover_storage_key = $2, cover_source = 'uploaded' WHERE id = $1`, [id, key]);
  return key;
}

async function list(qs = ''): Promise<{ status: number; body: any }> {
  const res = await app.inject({ method: 'GET', url: `/v1/recipes${qs}` });
  return { status: res.statusCode, body: res.json() };
}

const ids = (body: { items: { id: string }[] }) => body.items.map((i) => i.id);

test('list without q: newest first, 3 pages, thumbnail from position-0 screenshot or null', async () => {
  const uploadId = await seedUpload();
  const created: string[] = [];
  for (let i = 0; i < 5; i++) {
    created.push(
      await seedRecipe({
        title: `R${i}`,
        uploadId: i === 0 ? uploadId : null,
        createdAt: `2026-01-01 00:00:00.123${String(i).padStart(3, '0')}+00`,
      }),
    );
  }
  const expected = [...created].reverse();
  const seen: string[] = [];
  const sizes: number[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 4; page++) {
    const r = await list(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
    expect(r.status).toBe(200);
    sizes.push(r.body.items.length);
    seen.push(...ids(r.body));
    cursor = r.body.nextCursor;
    if (!cursor) break;
  }
  expect(sizes).toEqual([2, 2, 1]);
  expect(seen).toEqual(expected);

  const all = (await list()).body.items as { id: string; thumbnailUrl: string | null }[];
  expect(all.find((i) => i.id === created[0])!.thumbnailUrl).toBe(`memory://uploads/${uploadId}/0.png`);
  expect(all.find((i) => i.id === created[1])!.thumbnailUrl).toBeNull();
});

test('search: ingredient, simple-config and multi-word matches', async () => {
  const tomato = await seedRecipe({ title: 'Salad', ingredients: ['Cherry Tomatoes'] });
  const pollo = await seedRecipe({ title: 'Cena', ingredients: ['pollo'] });
  const both = await seedRecipe({ title: 'Roast', ingredients: ['chicken', 'garlic'] });
  await seedRecipe({ title: 'Soup', ingredients: ['chicken'] });

  expect(ids((await list('?q=tomato')).body)).toEqual([tomato]);
  expect(ids((await list('?q=pollo')).body)).toEqual([pollo]);
  expect(ids((await list('?q=' + encodeURIComponent('chicken garlic'))).body)).toEqual([both]);
});

test('search: title match ranks above a newer ingredient-only match', async () => {
  // Title match is OLDER, so only rank (not recency) can put it first.
  const titleMatch = await seedRecipe({ title: 'Basil pesto', ingredients: ['oil'], createdAt: '2026-01-01 00:00:00+00' });
  const ingredientOnly = await seedRecipe({ title: 'Salad', ingredients: ['basil'], createdAt: '2026-02-01 00:00:00+00' });
  expect(ids((await list('?q=basil')).body)).toEqual([titleMatch, ingredientOnly]);
});

test('search pagination: limit=1 crosses a rank boundary and an equal-rank pair, no gaps or duplicates', async () => {
  // Highest rank is the oldest; the two equal-rank ingredient-only matches tie-break on recency.
  const top = await seedRecipe({ title: 'Basil pesto', ingredients: ['oil'], createdAt: '2026-01-01 00:00:00.100000+00' });
  const tieOld = await seedRecipe({ title: 'Salad', ingredients: ['basil'], createdAt: '2026-02-01 00:00:00.100000+00' });
  const tieNew = await seedRecipe({ title: 'Salad', ingredients: ['basil'], createdAt: '2026-02-01 00:00:00.200000+00' });
  const expected = [top, tieNew, tieOld];
  expect(ids((await list('?q=basil')).body)).toEqual(expected);

  const seen: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const r = await list(`?q=basil&limit=1${cursor ? `&cursor=${cursor}` : ''}`);
    expect(r.status).toBe(200);
    seen.push(...ids(r.body));
    cursor = r.body.nextCursor;
    if (!cursor) break;
  }
  expect(seen).toEqual(expected);
});

test.each(['chicken -garlic', "'", 'the', 'a'.repeat(500)])('odd q %j -> 200', async (q) => {
  await seedRecipe({ ingredients: ['chicken'] });
  const r = await list(`?q=${encodeURIComponent(q)}`);
  expect(r.status).toBe(200);
});

test('blank q behaves like no q', async () => {
  await seedRecipe();
  await seedRecipe({ title: 'Other' });
  const plain = await list();
  const blank = await list('?q=' + encodeURIComponent('   '));
  expect(blank.status).toBe(200);
  expect(ids(blank.body)).toEqual(ids(plain.body));
  expect(ids(blank.body)).toHaveLength(2);
});

test('cursor errors: empty, garbage, rankless with q, bad timestamp -> 400 invalid_cursor', async () => {
  await seedRecipe({ ingredients: ['basil'] });
  const rankless = Buffer.from(JSON.stringify({ createdAt: '2026-01-01 00:00:00+00', id: randomUUID() })).toString('base64url');
  const badTs = Buffer.from(JSON.stringify({ createdAt: 'nonsense', id: randomUUID(), rank: 0.5 })).toString('base64url');
  for (const qs of ['?cursor=', '?cursor=garbage', `?q=basil&cursor=${rankless}`, `?cursor=${badTs}`, `?q=basil&cursor=${badTs}`]) {
    const r = await list(qs);
    expect(r.status, qs).toBe(400);
    expect(r.body.error.code, qs).toBe('invalid_cursor');
  }
  const badTz = Buffer.from(JSON.stringify({ createdAt: '2024-01-01 00:00 Foo/Bar', id: randomUUID() })).toString('base64url');
  expect((await list(`?cursor=${badTz}`)).body.error.code).toBe('invalid_cursor');
  // A ranked cursor without q is accepted.
  const ranked = Buffer.from(JSON.stringify({ createdAt: '2030-01-01 00:00:00+00', id: randomUUID(), rank: 0.5 })).toString('base64url');
  expect((await list(`?cursor=${ranked}`)).status).toBe(200);
});

test('GET /v1/uploads?cursor= (empty) -> 400 invalid_cursor', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/uploads?cursor=' });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.code).toBe('invalid_cursor');
});

test('GET detail returns fields, screenshots with urls; bad uuid and unknown id -> 404', async () => {
  const uploadId = await seedUpload(2);
  const id = await seedRecipe({ title: 'Detail', uploadId });
  const res = await app.inject({ method: 'GET', url: `/v1/recipes/${id}` });
  expect(res.statusCode).toBe(200);
  const b = res.json();
  expect(b).toMatchObject({
    id,
    title: 'Detail',
    steps: ['step one'],
    notes: ['a note'],
    warnings: ['a warning'],
    private: false,
    edited: false,
    uploadId,
    thumbnailUrl: `memory://uploads/${uploadId}/0.png`,
  });
  expect(b.ingredientGroups).toEqual(group('flour'));
  expect(b.screenshots.map((s: { position: number; url: string }) => [s.position, s.url])).toEqual([
    [0, `memory://uploads/${uploadId}/0.png`],
    [1, `memory://uploads/${uploadId}/1.png`],
  ]);
  for (const bad of ['not-a-uuid', randomUUID()]) {
    const r = await app.inject({ method: 'GET', url: `/v1/recipes/${bad}` });
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
  }
});

function validBody(over: Record<string, unknown> = {}) {
  return {
    title: 'Chicken soup',
    description: 'desc',
    servings: '4',
    prep_minutes: 5,
    cook_minutes: 30,
    total_minutes: 35,
    source: null,
    ingredient_groups: group('chicken'),
    steps: ['Boil'],
    notes: [],
    private: true,
    ...over,
  };
}

test('PUT replaces fields, sets edited, advances updatedAt, re-indexes search', async () => {
  const id = await seedRecipe({ title: 'Soup', ingredients: ['chiken'] });
  await pool.query(`UPDATE recipes SET updated_at = '2020-01-01 00:00:00+00' WHERE id = $1`, [id]);
  const before = (await app.inject({ method: 'GET', url: `/v1/recipes/${id}` })).json();
  expect(ids((await list('?q=chicken')).body)).toEqual([]);

  const res = await app.inject({ method: 'PUT', url: `/v1/recipes/${id}`, payload: validBody() });
  expect(res.statusCode).toBe(200);
  const b = res.json();
  expect(b).toMatchObject({
    id,
    title: 'Chicken soup',
    description: 'desc',
    servings: '4',
    prepMinutes: 5,
    cookMinutes: 30,
    totalMinutes: 35,
    source: null,
    steps: ['Boil'],
    notes: [],
    private: true,
    edited: true,
    warnings: ['a warning'],
  });
  expect(b.ingredientGroups).toEqual(group('chicken'));
  expect(new Date(b.updatedAt).getTime()).toBeGreaterThan(new Date(before.updatedAt).getTime());
  expect(b.createdAt).toBe(before.createdAt);
  expect(ids((await list('?q=chicken')).body)).toEqual([id]);
});

test.each([
  ['unknown unit', () => validBody({ ingredient_groups: [{ name: null, ingredients: [{ ...group('x')[0]!.ingredients[0], unit: 'bucket' }] }] })],
  ['negative minutes', () => validBody({ prep_minutes: -1 })],
  ['missing steps', () => { const b: Record<string, unknown> = validBody(); delete b.steps; return b; }],
  ['extra key warnings', () => validBody({ warnings: [] })],
])('PUT invalid (%s) -> 400 validation_error, recipe unchanged', async (_name, make) => {
  const id = await seedRecipe({ title: 'Original' });
  const res = await app.inject({ method: 'PUT', url: `/v1/recipes/${id}`, payload: make() });
  expect(res.statusCode).toBe(400);
  expect(res.json().error.code).toBe('validation_error');
  const after = (await app.inject({ method: 'GET', url: `/v1/recipes/${id}` })).json();
  expect(after.title).toBe('Original');
  expect(after.edited).toBe(false);
});

test('PUT unknown or malformed id -> 404', async () => {
  for (const id of [randomUUID(), 'nope']) {
    const res = await app.inject({ method: 'PUT', url: `/v1/recipes/${id}`, payload: validBody() });
    expect(res.statusCode).toBe(404);
  }
});

test('DELETE -> 204, then GET 404; upload and screenshots remain; unknown id 404', async () => {
  const uploadId = await seedUpload(2);
  const id = await seedRecipe({ uploadId });
  const del = await app.inject({ method: 'DELETE', url: `/v1/recipes/${id}` });
  expect(del.statusCode).toBe(204);
  expect((await app.inject({ method: 'GET', url: `/v1/recipes/${id}` })).statusCode).toBe(404);
  const { rows } = await pool.query(`SELECT (SELECT count(*) FROM uploads WHERE id = $1)::int AS u, (SELECT count(*) FROM screenshots WHERE upload_id = $1)::int AS s`, [uploadId]);
  expect(rows[0]).toEqual({ u: 1, s: 2 });
  for (const bad of [id, 'nope']) {
    expect((await app.inject({ method: 'DELETE', url: `/v1/recipes/${bad}` })).statusCode).toBe(404);
  }
});

test('cover wins over screenshot in list and detail', async () => {
  const uploadId = await seedUpload(2);
  const id = await seedRecipe({ uploadId });
  const key = await seedCover(id);
  const url = `memory://${key}`;
  const item = (await list()).body.items.find((i: { id: string }) => i.id === id);
  expect(item.thumbnailUrl).toBe(url);
  const d = (await app.inject({ method: 'GET', url: `/v1/recipes/${id}` })).json();
  expect(d.thumbnailUrl).toBe(url);
  expect(d.cover).toEqual({ url, source: 'uploaded' });
  expect(d.screenshots).toHaveLength(2);
});

test('cover without upload', async () => {
  const id = await seedRecipe({ uploadId: null });
  const key = await seedCover(id);
  expect((await list()).body.items[0].thumbnailUrl).toBe(`memory://${key}`);
  const d = (await app.inject({ method: 'GET', url: `/v1/recipes/${id}` })).json();
  expect(d.thumbnailUrl).toBe(`memory://${key}`);
});

test('no cover: detail.cover is null and thumbnail falls back to screenshot or null', async () => {
  const uploadId = await seedUpload(1);
  const withShot = await seedRecipe({ uploadId });
  const bare = await seedRecipe({ uploadId: null });
  const a = (await app.inject({ method: 'GET', url: `/v1/recipes/${withShot}` })).json();
  expect(a.cover).toBeNull();
  expect(a.thumbnailUrl).toBe(`memory://uploads/${uploadId}/0.png`);
  const b = (await app.inject({ method: 'GET', url: `/v1/recipes/${bare}` })).json();
  expect(b.cover).toBeNull();
  expect(b.thumbnailUrl).toBeNull();
});

test('cover pair check constraint', async () => {
  const id = await seedRecipe();
  await expect(pool.query(`UPDATE recipes SET cover_source = 'uploaded' WHERE id = $1`, [id])).rejects.toThrow();
  await expect(pool.query(`UPDATE recipes SET cover_storage_key = 'covers/x.jpg' WHERE id = $1`, [id])).rejects.toThrow();
});

test('DELETE recipe deletes its cover object', async () => {
  const uploadId = await seedUpload(1);
  await storage.put(`uploads/${uploadId}/0.png`, Buffer.from('png'), 'image/png');
  const id = await seedRecipe({ uploadId });
  const key = await seedCover(id);
  expect((await app.inject({ method: 'DELETE', url: `/v1/recipes/${id}` })).statusCode).toBe(204);
  expect(storage.keys()).not.toContain(key);
  expect(storage.keys()).toContain(`uploads/${uploadId}/0.png`);
});
