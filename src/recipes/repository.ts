import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AppDeps } from '../app.js';
import * as schema from '../db/schema.js';
import type { RecipeRow } from '../db/schema.js';
import type { IngredientGroup } from '../extractor/schemas.js';
import { AppError } from '../http/errors.js';
import { decodeCursor, encodeCursor } from '../pagination.js';
import type { RecipeUpdate } from './schemas.js';

export interface RecipeSummary {
  id: string;
  title: string | null;
  servings: string | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  source: string | null;
  thumbnailUrl: string | null;
  createdAt: string;
}

export interface RecipeDetail extends RecipeSummary {
  description: string | null;
  ingredientGroups: IngredientGroup[];
  steps: string[];
  notes: string[];
  warnings: string[];
  private: boolean;
  edited: boolean;
  uploadId: string | null;
  updatedAt: string;
  screenshots: { id: string; position: number; url: string }[];
}

const { recipes, screenshots } = schema;

const notFound = () => new AppError(404, 'not_found', 'Recipe not found');
const invalidCursor = () => new AppError(400, 'invalid_cursor', 'Invalid cursor');

function toSummary(r: RecipeRow, thumbnailUrl: string | null): RecipeSummary {
  return {
    id: r.id,
    title: r.title,
    servings: r.servings,
    prepMinutes: r.prepMinutes,
    cookMinutes: r.cookMinutes,
    totalMinutes: r.totalMinutes,
    source: r.source,
    thumbnailUrl,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Position-0 screenshot url per upload id (one query, then presign each). */
async function thumbnails(deps: AppDeps, uploadIds: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(uploadIds.filter((u): u is string => u !== null))];
  if (wanted.length === 0) return new Map();
  const shots = await deps.db
    .select({ uploadId: screenshots.uploadId, storageKey: screenshots.storageKey })
    .from(screenshots)
    .where(and(inArray(screenshots.uploadId, wanted), eq(screenshots.position, 0)));
  const urls = await Promise.all(shots.map((s) => deps.storage.presignGet(s.storageKey)));
  return new Map(shots.map((s, i) => [s.uploadId, urls[i]!]));
}

export async function listRecipes(
  deps: AppDeps,
  opts: { q?: string; cursor?: string; limit: number },
): Promise<{ items: RecipeSummary[]; nextCursor: string | null }> {
  const { db } = deps;
  const q = opts.q?.trim() ?? '';
  const after = opts.cursor !== undefined ? decodeCursor(opts.cursor) : undefined;
  if (q && after && after.rank === undefined) throw invalidCursor();

  // Each entry: recipe id plus the keyset values (created_at as text keeps microseconds).
  let page: { id: string; cursorTs: string; rank?: number }[];
  let hasMore: boolean;
  try {
    if (q) {
      const result = await db.execute<{ id: string; cursor_ts: string; rank: number }>(sql`
        WITH q AS (
          SELECT websearch_to_tsquery('english', ${q}) || websearch_to_tsquery('simple', ${q}) AS tsq
        )
        SELECT r.id, r.created_at::text AS cursor_ts, ts_rank(r.search, q.tsq)::real AS rank
        FROM recipes r, q
        WHERE r.search @@ q.tsq
          ${
            after
              ? sql`AND (ts_rank(r.search, q.tsq)::real, r.created_at, r.id)
                      < (${after.rank}::real, ${after.createdAt}::timestamptz, ${after.id}::uuid)`
              : sql``
          }
        ORDER BY rank DESC, r.created_at DESC, r.id DESC
        LIMIT ${opts.limit + 1}`);
      hasMore = result.rows.length > opts.limit;
      page = result.rows
        .slice(0, opts.limit)
        .map((r) => ({ id: r.id, cursorTs: r.cursor_ts, rank: Number(r.rank) }));
    } else {
      const rows = await db
        .select({ id: recipes.id, cursorTs: sql<string>`${recipes.createdAt}::text` })
        .from(recipes)
        .where(
          after
            ? sql`(${recipes.createdAt}, ${recipes.id}) < (${after.createdAt}::timestamptz, ${after.id}::uuid)`
            : undefined,
        )
        .orderBy(sql`${recipes.createdAt} DESC`, sql`${recipes.id} DESC`)
        .limit(opts.limit + 1);
      hasMore = rows.length > opts.limit;
      page = rows.slice(0, opts.limit);
    }
  } catch (err) {
    if (after && isInvalidDatetime(err)) throw invalidCursor();
    throw err;
  }

  const last = page[page.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor({
          createdAt: last.cursorTs,
          id: last.id,
          ...(last.rank !== undefined ? { rank: last.rank } : {}),
        })
      : null;
  if (page.length === 0) return { items: [], nextCursor };

  const rows = await db
    .select()
    .from(recipes)
    .where(inArray(recipes.id, page.map((p) => p.id)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  const thumbs = await thumbnails(deps, rows.map((r) => r.uploadId));
  const items = page.flatMap((p) => {
    const row = byId.get(p.id);
    return row ? [toSummary(row, row.uploadId ? (thumbs.get(row.uploadId) ?? null) : null)] : [];
  });
  return { items, nextCursor };
}

async function toDetail(deps: AppDeps, r: RecipeRow): Promise<RecipeDetail> {
  const shots = r.uploadId
    ? await deps.db
        .select()
        .from(screenshots)
        .where(eq(screenshots.uploadId, r.uploadId))
        .orderBy(screenshots.position)
    : [];
  const screenshotViews = await Promise.all(
    shots.map(async (s) => ({ id: s.id, position: s.position, url: await deps.storage.presignGet(s.storageKey) })),
  );
  return {
    ...toSummary(r, screenshotViews.find((s) => s.position === 0)?.url ?? null),
    description: r.description,
    ingredientGroups: r.ingredientGroups,
    steps: r.steps,
    notes: r.notes,
    warnings: r.warnings,
    private: r.private,
    edited: r.edited,
    uploadId: r.uploadId,
    updatedAt: r.updatedAt.toISOString(),
    screenshots: screenshotViews,
  };
}

export async function getRecipe(deps: AppDeps, id: string): Promise<RecipeDetail> {
  const [row] = await deps.db.select().from(recipes).where(eq(recipes.id, id));
  if (!row) throw notFound();
  return toDetail(deps, row);
}

export async function updateRecipe(deps: AppDeps, id: string, body: RecipeUpdate): Promise<RecipeDetail> {
  const [row] = await deps.db
    .update(recipes)
    .set({
      title: body.title,
      description: body.description,
      servings: body.servings,
      prepMinutes: body.prep_minutes,
      cookMinutes: body.cook_minutes,
      totalMinutes: body.total_minutes,
      source: body.source,
      ingredientGroups: body.ingredient_groups,
      steps: body.steps,
      notes: body.notes,
      private: body.private,
      edited: true,
      updatedAt: sql`now()`,
    })
    .where(eq(recipes.id, id))
    .returning();
  if (!row) throw notFound();
  return toDetail(deps, row);
}

export async function deleteRecipe(deps: AppDeps, id: string): Promise<void> {
  const deleted = await deps.db.delete(recipes).where(eq(recipes.id, id)).returning({ id: recipes.id });
  if (deleted.length === 0) throw notFound();
}

function isInvalidDatetime(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null
      ? ((err as { code?: unknown; cause?: { code?: unknown } }).cause?.code ?? (err as { code?: unknown }).code)
      : undefined;
  // 22007 invalid_datetime_format, 22008 datetime_field_overflow
  return code === '22007' || code === '22008';
}
