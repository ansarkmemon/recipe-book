import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { recipes, screenshots, uploads } from '../src/db/schema.js';
import type { ExtractorClient, ScreenshotInput } from '../src/extractor/client.js';
import type { ExtractorOutcome } from '../src/extractor/outcome.js';
import { createMemoryStorage } from '../src/storage/storage.js';
import { processExtraction, type ExtractionJob } from '../src/uploads/process-extraction.js';
import { testDb, truncateAll } from './helpers/db.js';
import { nullTitleRecipe, sampleExtraction } from './helpers/fixtures.js';

const { pool, db } = testDb();
let storage: ReturnType<typeof createMemoryStorage>;
let uploadId: string;
let received: ScreenshotInput[][];
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

const BYTES = [Buffer.from('first-bytes'), Buffer.from('second-bytes')];

beforeEach(async () => {
  await truncateAll(pool);
  storage = createMemoryStorage();
  received = [];
  log.warn.mockClear();
  const [u] = await db.insert(uploads).values({ status: 'pending' }).returning();
  uploadId = u!.id;
  // Insert position 1 first so ordering must come from `position`, not insertion.
  for (const position of [1, 0]) {
    const key = `uploads/${uploadId}/${position}`;
    await storage.put(key, BYTES[position]!, 'image/png');
    await db.insert(screenshots).values({
      uploadId,
      position,
      storageKey: key,
      contentType: 'image/png',
      sizeBytes: BYTES[position]!.length,
    });
  }
});

afterAll(async () => {
  await pool.end();
});

function extractorReturning(outcome: ExtractorOutcome): ExtractorClient {
  return {
    async extract(s) {
      received.push(s);
      return outcome;
    },
  };
}

function run(outcome: ExtractorOutcome, job: Partial<ExtractionJob> = {}, id = uploadId) {
  return processExtraction(
    { db, storage, extractor: extractorReturning(outcome), log },
    { data: { uploadId: id }, retryCount: 0, retryLimit: 2, ...job },
  );
}

const success: ExtractorOutcome = { kind: 'success', extraction: sampleExtraction };

async function getUpload() {
  const [u] = await db.select().from(uploads).where(eq(uploads.id, uploadId));
  return u!;
}

test('success stores recipes and marks upload succeeded', async () => {
  const withWarnings = { ...sampleExtraction, warnings: ['blurry'] };
  await run({ kind: 'success', extraction: withWarnings });
  const u = await getUpload();
  expect(u.status).toBe('succeeded');
  expect(u.warnings).toEqual(['blurry']);
  expect(u.attempts).toBe(1);
  expect(u.failureCode).toBeNull();
  const rows = await db.select().from(recipes).where(eq(recipes.uploadId, uploadId));
  expect(rows).toHaveLength(sampleExtraction.recipes.length);
  expect(sampleExtraction.recipes.length).toBe(2);
  for (const src of sampleExtraction.recipes) {
    const row = rows.find((r) => r.title === src.title)!;
    expect(row.ingredientGroups).toEqual(src.ingredient_groups);
    expect(row.steps).toEqual(src.steps);
    expect(row.notes).toEqual(src.notes);
    expect(row.warnings).toEqual(src.warnings);
    expect(row.source).toBe(src.source);
    expect(row.edited).toBe(false);
    expect(row.private).toBe(false);
  }
});

test('extractor receives screenshots in position order with stored bytes', async () => {
  await run(success);
  expect(received).toHaveLength(1);
  expect(received[0]!.map((s) => s.data.toString())).toEqual(['first-bytes', 'second-bytes']);
  expect(received[0]!.every((s) => s.contentType === 'image/png')).toBe(true);
});

test('recipe with null title and no ingredients is stored', async () => {
  await run({
    kind: 'success',
    extraction: { recipes: [{ ...nullTitleRecipe, title: null, ingredient_groups: [] }], warnings: [], no_recipe_reason: null },
  });
  const rows = await db.select().from(recipes).where(eq(recipes.uploadId, uploadId));
  expect(rows).toHaveLength(1);
  expect(rows[0]!.title).toBeNull();
  expect(rows[0]!.ingredientGroups).toEqual([]);
});

test('no_recipe sets status and reason without throwing', async () => {
  await run({ kind: 'no_recipe', reason: 'just a meme' });
  const u = await getUpload();
  expect(u.status).toBe('no_recipe');
  expect(u.noRecipeReason).toBe('just a meme');
  expect(await db.select().from(recipes)).toHaveLength(0);
});

test('permanent failure marks failed without throwing', async () => {
  await run({ kind: 'permanent', code: 'bad_image' });
  const u = await getUpload();
  expect(u.status).toBe('failed');
  expect(u.failureCode).toBe('bad_image');
});

test('transient with retries left throws and leaves upload processing', async () => {
  await expect(run({ kind: 'transient', code: 'extractor_timeout' }, { retryCount: 0, retryLimit: 2 })).rejects.toThrow();
  const u = await getUpload();
  expect(u.status).toBe('processing');
  expect(u.attempts).toBe(1);
});

test('transient on last attempt marks failed without throwing', async () => {
  await run({ kind: 'transient', code: 'extractor_timeout' }, { retryCount: 2, retryLimit: 2 });
  const u = await getUpload();
  expect(u.status).toBe('failed');
  expect(u.failureCode).toBe('extractor_timeout');
});

test('running the same success job twice yields exactly 2 recipes', async () => {
  await run(success);
  await run(success);
  const rows = await db.select().from(recipes).where(eq(recipes.uploadId, uploadId));
  expect(rows).toHaveLength(2);
  expect(received).toHaveLength(1);
  expect((await getUpload()).attempts).toBe(1);
});

test('upload failed by the sweeper then success arrives -> succeeded', async () => {
  await db.update(uploads).set({ status: 'failed', failureCode: 'timeout' }).where(eq(uploads.id, uploadId));
  await run(success);
  const u = await getUpload();
  expect(u.status).toBe('succeeded');
  expect(u.failureCode).toBeNull();
  expect(await db.select().from(recipes).where(eq(recipes.uploadId, uploadId))).toHaveLength(2);
});

test('unknown uploadId logs a warning and does not throw', async () => {
  await run(success, {}, '00000000-0000-0000-0000-000000000000');
  expect(log.warn).toHaveBeenCalledTimes(1);
  expect(received).toHaveLength(0);
});
