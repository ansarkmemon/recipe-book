import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { AppDeps } from '../app.js';
import * as schema from '../db/schema.js';
import type { ScreenshotRow, UploadRow } from '../db/schema.js';
import { AppError } from '../http/errors.js';
import { enqueueExtraction } from '../jobs/queue.js';
import { decodeCursor, encodeCursor } from '../pagination.js';
import { detectImageType, type ImageType } from '../storage/image-type.js';
import type { ScreenshotStorage } from '../storage/storage.js';

export interface IncomingFile {
  data: Buffer;
  filename: string;
}

export interface UploadView {
  id: string;
  status: UploadRow['status'];
  failureCode: string | null;
  noRecipeReason: string | null;
  warnings: string[];
  attempts: number;
  createdAt: string;
  updatedAt: string;
  screenshots: { id: string; position: number; url: string }[];
  recipeIds: string[];
}

const EXTENSIONS: Record<ImageType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export function invalidScreenshotCount(max: number): AppError {
  return new AppError(
    422,
    'invalid_screenshot_count',
    `Upload between 1 and ${max} screenshots`,
    { max },
  );
}

export async function toUploadView(
  storage: ScreenshotStorage,
  upload: UploadRow,
  shots: ScreenshotRow[],
  recipeIds: string[],
): Promise<UploadView> {
  const ordered = [...shots].sort((a, b) => a.position - b.position);
  return {
    id: upload.id,
    status: upload.status,
    failureCode: upload.failureCode,
    noRecipeReason: upload.noRecipeReason,
    warnings: upload.warnings,
    attempts: upload.attempts,
    createdAt: upload.createdAt.toISOString(),
    updatedAt: upload.updatedAt.toISOString(),
    screenshots: await Promise.all(
      ordered.map(async (s) => ({
        id: s.id,
        position: s.position,
        url: await storage.presignGet(s.storageKey),
      })),
    ),
    recipeIds,
  };
}

/**
 * Validates the files, stores them, then inserts the upload + screenshots and enqueues the
 * extraction job in one transaction. On any failure after storing, stored objects are deleted.
 * Size limits are enforced upstream while streaming the multipart body.
 */
export async function createUpload(deps: AppDeps, files: IncomingFile[]): Promise<UploadView> {
  const { config, pool, boss, storage } = deps;
  if (files.length < 1 || files.length > config.maxScreenshots) {
    throw invalidScreenshotCount(config.maxScreenshots);
  }

  const uploadId = randomUUID();
  const prepared = files.map((file, position) => {
    const contentType = detectImageType(file.data);
    if (!contentType) {
      throw new AppError(
        415,
        'unsupported_image_type',
        'Screenshots must be PNG, JPEG or WEBP images',
        { filename: file.filename },
      );
    }
    return {
      position,
      contentType,
      data: file.data,
      storageKey: `uploads/${uploadId}/${position}.${EXTENSIONS[contentType]}`,
    };
  });
  const keys = prepared.map((p) => p.storageKey);

  // allSettled so no put is still in flight when we clean up after a failure.
  const puts = await Promise.allSettled(
    prepared.map((p) => storage.put(p.storageKey, p.data, p.contentType)),
  );
  const failedPut = puts.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failedPut) {
    await deleteQuietly(storage, keys);
    throw failedPut.reason;
  }

  let upload: UploadRow;
  let shots: ScreenshotRow[];
  const client = await pool.connect();
  let releaseErr: Error | undefined;
  try {
    await client.query('BEGIN');
    const tx = drizzle(client, { schema });
    [upload] = (await tx
      .insert(schema.uploads)
      .values({ id: uploadId, status: 'pending' })
      .returning()) as [UploadRow];
    shots = await tx
      .insert(schema.screenshots)
      .values(
        prepared.map((p) => ({
          uploadId,
          position: p.position,
          storageKey: p.storageKey,
          contentType: p.contentType,
          sizeBytes: p.data.length,
        })),
      )
      .returning();
    await enqueueExtraction(boss, uploadId, client);
    await client.query('COMMIT');
  } catch (err) {
    // If ROLLBACK itself fails the connection is unusable: discard it rather than pool it.
    await client.query('ROLLBACK').catch((e: Error) => (releaseErr = e));
    await deleteQuietly(storage, keys);
    throw err;
  } finally {
    client.release(releaseErr);
  }
  return toUploadView(storage, upload, shots, []);
}

const notFound = () => new AppError(404, 'not_found', 'Upload not found');

export async function getUpload(deps: AppDeps, id: string): Promise<UploadView> {
  const [upload] = await deps.db.select().from(schema.uploads).where(eq(schema.uploads.id, id));
  if (!upload) throw notFound();
  const [views] = await toViews(deps, [upload]);
  return views!;
}

export async function listUploads(
  deps: AppDeps,
  opts: { cursor?: string; limit: number },
): Promise<{ items: UploadView[]; nextCursor: string | null }> {
  const { db } = deps;
  const after = opts.cursor !== undefined ? decodeCursor(opts.cursor) : undefined;
  const { uploads } = schema;
  // The cursor carries created_at as Postgres text so microseconds survive the round trip.
  let rows;
  try {
    rows = await db
      .select({ upload: getTableColumns(uploads), cursorTs: sql<string>`${uploads.createdAt}::text` })
      .from(uploads)
      .where(
        after
          ? sql`(${uploads.createdAt}, ${uploads.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)`
          : undefined,
      )
      .orderBy(desc(uploads.createdAt), desc(uploads.id))
      .limit(opts.limit + 1);
  } catch (err) {
    // A createdAt string that is not a valid timestamp only fails inside Postgres.
    if (after && isInvalidDatetime(err)) throw new AppError(400, 'invalid_cursor', 'Invalid cursor');
    throw err;
  }
  const page = rows.slice(0, opts.limit);
  const last = page[page.length - 1];
  const nextCursor =
    rows.length > opts.limit && last ? encodeCursor({ createdAt: last.cursorTs, id: last.upload.id }) : null;
  return { items: await toViews(deps, page.map((r) => r.upload)), nextCursor };
}

/**
 * Moves a failed / no_recipe upload back to pending and enqueues extraction, in one
 * transaction. `attempts` is left alone: it counts every attempt.
 */
export async function retryUpload(deps: AppDeps, id: string): Promise<UploadView> {
  const { pool, boss } = deps;
  let upload: UploadRow | undefined;
  const client = await pool.connect();
  let releaseErr: Error | undefined;
  try {
    await client.query('BEGIN');
    const tx = drizzle(client, { schema });
    [upload] = await tx
      .update(schema.uploads)
      .set({ status: 'pending', failureCode: null, noRecipeReason: null, updatedAt: sql`now()` })
      .where(and(eq(schema.uploads.id, id), inArray(schema.uploads.status, ['failed', 'no_recipe'])))
      .returning();
    if (upload) await enqueueExtraction(boss, id, client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch((e: Error) => (releaseErr = e));
    throw err;
  } finally {
    client.release(releaseErr);
  }
  if (!upload) {
    const [existing] = await deps.db
      .select({ id: schema.uploads.id })
      .from(schema.uploads)
      .where(eq(schema.uploads.id, id));
    if (!existing) throw notFound();
    throw new AppError(409, 'invalid_state', 'Only failed or no_recipe uploads can be retried');
  }
  const [view] = await toViews(deps, [upload]);
  return view!;
}

async function toViews(deps: AppDeps, uploads: UploadRow[]): Promise<UploadView[]> {
  if (uploads.length === 0) return [];
  const { db, storage } = deps;
  const ids = uploads.map((u) => u.id);
  const [shots, recipes] = await Promise.all([
    db.select().from(schema.screenshots).where(inArray(schema.screenshots.uploadId, ids)),
    db
      .select({ id: schema.recipes.id, uploadId: schema.recipes.uploadId })
      .from(schema.recipes)
      .where(inArray(schema.recipes.uploadId, ids))
      .orderBy(asc(schema.recipes.createdAt), asc(schema.recipes.id)),
  ]);
  return Promise.all(
    uploads.map((u) =>
      toUploadView(
        storage,
        u,
        shots.filter((s) => s.uploadId === u.id),
        recipes.filter((r) => r.uploadId === u.id).map((r) => r.id),
      ),
    ),
  );
}

function isInvalidDatetime(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null
      ? ((err as { code?: unknown; cause?: { code?: unknown } }).cause?.code ?? (err as { code?: unknown }).code)
      : undefined;
  // 22007 invalid_datetime_format, 22008 datetime_field_overflow
  return code === '22007' || code === '22008';
}

async function deleteQuietly(storage: ScreenshotStorage, keys: string[]): Promise<void> {
  // Best effort: the original error is what the caller needs to see.
  await storage
    .delete(keys)
    .catch((err) => console.error('failed to delete screenshots', keys, err));
}
