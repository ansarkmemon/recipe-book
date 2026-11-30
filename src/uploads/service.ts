import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { AppDeps } from '../app.js';
import * as schema from '../db/schema.js';
import type { ScreenshotRow, UploadRow } from '../db/schema.js';
import { AppError } from '../http/errors.js';
import { enqueueExtraction } from '../jobs/queue.js';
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

async function deleteQuietly(storage: ScreenshotStorage, keys: string[]): Promise<void> {
  // Best effort: the original error is what the caller needs to see.
  await storage
    .delete(keys)
    .catch((err) => console.error('failed to delete screenshots', keys, err));
}
