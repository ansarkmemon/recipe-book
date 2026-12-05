import type { FastifyBaseLogger, FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { AppError } from '../http/errors.js';
import { errorCode, hasStatusCode } from '../http/multipart.js';
import { parseLimit } from '../pagination.js';
import { removeCover, setCover } from './cover.js';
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

  app.put('/v1/recipes/:id/cover', async (request) => {
    const id = recipeId(request.params);
    const data = await readCoverFile(request, deps.config.maxScreenshotBytes);
    const { recipe, replacedKey } = await setCover(deps, id, data);
    if (replacedKey) await deleteObjectQuietly(deps, request.log, replacedKey);
    return recipe;
  });

  app.delete('/v1/recipes/:id/cover', async (request) => {
    const { recipe, removedKey } = await removeCover(deps, recipeId(request.params));
    if (removedKey) await deleteObjectQuietly(deps, request.log, removedKey);
    return recipe;
  });

  app.delete('/v1/recipes/:id', async (request, reply) => {
    const { coverStorageKey } = await deleteRecipe(deps, recipeId(request.params));
    if (coverStorageKey) await deleteObjectQuietly(deps, request.log, coverStorageKey);
    return reply.status(204).send();
  });
}

const COVER_FIELD = 'file';

/** Reads exactly one file from the `file` field; nothing else is allowed in the body. */
async function readCoverFile(request: FastifyRequest, maxBytes: number): Promise<Buffer> {
  if (!request.isMultipart()) {
    throw new AppError(400, 'validation_error', 'Expected a multipart/form-data body');
  }
  let file: Buffer | null = null;
  try {
    for await (const part of request.parts()) {
      if (part.type === 'field') {
        throw new AppError(400, 'validation_error', `Unexpected field "${part.fieldname}"`, { field: part.fieldname });
      }
      if (part.fieldname !== COVER_FIELD) {
        throw new AppError(400, 'validation_error', `The cover must be sent in the "${COVER_FIELD}" field`, {
          field: part.fieldname,
        });
      }
      if (file) throw new AppError(400, 'validation_error', 'Send exactly one cover image');
      try {
        file = await part.toBuffer();
      } catch (err) {
        if (errorCode(err) === 'FST_REQ_FILE_TOO_LARGE') {
          throw new AppError(413, 'cover_too_large', `The cover must be at most ${maxBytes} bytes`);
        }
        throw err;
      }
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (errorCode(err) === 'FST_FILES_LIMIT') throw new AppError(400, 'validation_error', 'Send exactly one cover image');
    if (hasStatusCode(err)) throw err;
    throw new AppError(400, 'validation_error', 'Malformed multipart body');
  }
  if (!file) throw new AppError(400, 'validation_error', 'Send exactly one cover image');
  return file;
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
