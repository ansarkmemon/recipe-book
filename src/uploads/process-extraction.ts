import { asc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { recipes, screenshots, uploads } from '../db/schema.js';
import type { ExtractorClient } from '../extractor/client.js';
import type { ScreenshotStorage } from '../storage/storage.js';

export interface ExtractionJob {
  data: { uploadId: string };
  retryCount: number;
  retryLimit: number;
}

export interface ProcessDeps {
  db: Db;
  storage: ScreenshotStorage;
  extractor: ExtractorClient;
  log: Pick<Console, 'info' | 'warn' | 'error'>;
}

/** Throws only to request a pg-boss retry (transient outcome with retries left). */
export async function processExtraction(deps: ProcessDeps, job: ExtractionJob): Promise<void> {
  const { db, storage, extractor, log } = deps;
  const { uploadId } = job.data;

  // Claim the upload. A succeeded upload is never reprocessed; failed (e.g. swept) ones are revived.
  const claimed = await db.execute(sql`
    UPDATE uploads
    SET status = 'processing', attempts = attempts + 1, updated_at = now()
    WHERE id = ${uploadId} AND status <> 'succeeded'
    RETURNING id
  `);
  if (claimed.rows.length === 0) {
    log.warn(`extract-upload: upload ${uploadId} not found or already succeeded; skipping`);
    return;
  }

  const shots = await db
    .select()
    .from(screenshots)
    .where(eq(screenshots.uploadId, uploadId))
    .orderBy(asc(screenshots.position));
  const inputs = await Promise.all(
    shots.map(async (s, i) => ({
      data: await storage.get(s.storageKey),
      contentType: s.contentType,
      filename: `screenshot-${i}`,
    })),
  );

  const outcome = await extractor.extract(inputs);

  if (outcome.kind === 'transient' && job.retryCount < job.retryLimit) {
    throw new Error(`extractor transient failure (${outcome.code}); retrying`);
  }

  await db.transaction(async (tx) => {
    const locked = await tx.execute(sql`SELECT status FROM uploads WHERE id = ${uploadId} FOR UPDATE`);
    if (locked.rows[0]?.status === 'succeeded') return;

    switch (outcome.kind) {
      case 'success': {
        const { extraction } = outcome;
        if (extraction.recipes.length > 0) {
          await tx.insert(recipes).values(
            extraction.recipes.map((r) => ({
              uploadId,
              title: r.title,
              description: r.description,
              servings: r.servings,
              prepMinutes: r.prep_minutes,
              cookMinutes: r.cook_minutes,
              totalMinutes: r.total_minutes,
              source: r.source,
              ingredientGroups: r.ingredient_groups,
              steps: r.steps,
              notes: r.notes,
              warnings: r.warnings,
            })),
          );
        }
        await tx
          .update(uploads)
          .set({
            status: 'succeeded',
            warnings: extraction.warnings,
            failureCode: null,
            noRecipeReason: null,
            updatedAt: sql`now()`,
          })
          .where(eq(uploads.id, uploadId));
        break;
      }
      case 'no_recipe':
        await tx
          .update(uploads)
          .set({ status: 'no_recipe', noRecipeReason: outcome.reason, failureCode: null, updatedAt: sql`now()` })
          .where(eq(uploads.id, uploadId));
        break;
      case 'permanent':
      case 'transient':
        await tx
          .update(uploads)
          .set({ status: 'failed', failureCode: outcome.code, updatedAt: sql`now()` })
          .where(eq(uploads.id, uploadId));
        break;
    }
  });
}
