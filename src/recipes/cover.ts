import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { AppDeps } from '../app.js';
import type { RecipeDetail } from '../api-types.js';
import { recipes } from '../db/schema.js';
import { AppError } from '../http/errors.js';
import { detectImageType, IMAGE_EXTENSIONS } from '../storage/image-type.js';
import { toDetail } from './repository.js';

const notFound = () => new AppError(404, 'not_found', 'Recipe not found');

/**
 * Stores the image under a fresh key, then points the recipe at it. Every cover gets a new key:
 * clients identify images by URL path, so a reused key would keep showing the old picture.
 * The caller deletes `replacedKey` (best effort) once this returns.
 */
export async function setCover(
  deps: AppDeps,
  id: string,
  data: Buffer,
): Promise<{ recipe: RecipeDetail; replacedKey: string | null }> {
  const { db, storage } = deps;
  const [exists] = await db.select({ id: recipes.id }).from(recipes).where(eq(recipes.id, id));
  if (!exists) throw notFound();

  const contentType = detectImageType(data);
  if (!contentType) {
    throw new AppError(415, 'unsupported_image_type', 'Cover must be a PNG, JPEG or WEBP image');
  }

  const key = `covers/${id}/${randomUUID()}.${IMAGE_EXTENSIONS[contentType]}`;
  await storage.put(key, data, contentType);

  const result = await db.transaction(async (tx) => {
    const [old] = await tx
      .select({ key: recipes.coverStorageKey })
      .from(recipes)
      .where(eq(recipes.id, id))
      .for('update');
    if (!old) return null;
    const [row] = await tx
      .update(recipes)
      .set({ coverStorageKey: key, coverSource: 'uploaded', edited: true, updatedAt: sql`now()` })
      .where(eq(recipes.id, id))
      .returning();
    return { row: row!, replacedKey: old.key };
  });

  if (!result) {
    // The recipe was deleted while the image was uploading.
    await storage.delete([key]).catch(() => {});
    throw notFound();
  }
  return { recipe: await toDetail(deps, result.row), replacedKey: result.replacedKey };
}

/** Clears the cover. Idempotent: with no cover, the recipe is returned unchanged. */
export async function removeCover(
  deps: AppDeps,
  id: string,
): Promise<{ recipe: RecipeDetail; removedKey: string | null }> {
  const { db } = deps;
  const result = await db.transaction(async (tx) => {
    const [old] = await tx.select().from(recipes).where(eq(recipes.id, id)).for('update');
    if (!old) return null;
    if (old.coverStorageKey === null) return { row: old, removedKey: null };
    const [row] = await tx
      .update(recipes)
      .set({ coverStorageKey: null, coverSource: null, edited: true, updatedAt: sql`now()` })
      .where(eq(recipes.id, id))
      .returning();
    return { row: row!, removedKey: old.coverStorageKey };
  });
  if (!result) throw notFound();
  return { recipe: await toDetail(deps, result.row), removedKey: result.removedKey };
}
