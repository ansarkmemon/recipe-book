import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { AppError } from '../http/errors.js';
import { parseLimit } from '../pagination.js';
import { deleteRecipe, getRecipe, listRecipes, updateRecipe } from './repository.js';
import { RecipeUpdateSchema } from './schemas.js';

export async function recipeRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.get('/v1/recipes', async (request) => {
    const { q, cursor, limit } = request.query as { q?: unknown; cursor?: unknown; limit?: unknown };
    if (q !== undefined && typeof q !== 'string') {
      throw new AppError(400, 'validation_error', 'q must be a string');
    }
    if (cursor !== undefined && typeof cursor !== 'string') {
      throw new AppError(400, 'invalid_cursor', 'Invalid cursor');
    }
    return listRecipes(deps, {
      limit: parseLimit(limit),
      ...(q !== undefined ? { q } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
    });
  });

  app.get('/v1/recipes/:id', async (request) => getRecipe(deps, recipeId(request.params)));

  app.put('/v1/recipes/:id', async (request) => {
    const id = recipeId(request.params);
    // Validate before any write so a bad body leaves the recipe untouched.
    const parsed = RecipeUpdateSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError(400, 'validation_error', 'Invalid recipe body', { issues: parsed.error.issues });
    }
    return updateRecipe(deps, id, parsed.data);
  });

  app.delete('/v1/recipes/:id', async (request, reply) => {
    const { coverStorageKey } = await deleteRecipe(deps, recipeId(request.params));
    if (coverStorageKey) await deleteObjectQuietly(deps, request.log, coverStorageKey);
    return reply.status(204).send();
  });
}

/** Removes an object no row points at any more. A leftover object is harmless, so failures are only logged. */
export async function deleteObjectQuietly(deps: AppDeps, log: FastifyBaseLogger, key: string): Promise<void> {
  await deps.storage.delete([key]).catch((err: unknown) => log.warn({ err, key }, 'cover delete failed'));
}

/** A malformed id can never match a row, so it is a 404 rather than a validation error. */
function recipeId(params: unknown): string {
  const parsed = z.uuid().safeParse((params as { id?: unknown }).id);
  if (!parsed.success) throw new AppError(404, 'not_found', 'Recipe not found');
  return parsed.data;
}
