import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../app.js';
import { AppError } from '../http/errors.js';
import { z } from 'zod';
import { parseLimit } from '../pagination.js';
import {
  createUpload,
  getUpload,
  invalidScreenshotCount,
  listUploads,
  retryUpload,
  type IncomingFile,
} from './service.js';

const FILES_FIELD = 'files';

export async function uploadRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  app.post('/v1/uploads', async (request, reply) => {
    if (!request.isMultipart()) {
      throw new AppError(400, 'validation_error', 'Expected a multipart/form-data body');
    }

    // Read the whole body before touching storage or the DB; size and count limits are
    // enforced by @fastify/multipart while streaming.
    const files: IncomingFile[] = [];
    try {
      for await (const part of request.parts()) {
        if (part.type === 'field') {
          throw new AppError(400, 'validation_error', `Unexpected field "${part.fieldname}"`, {
            field: part.fieldname,
          });
        }
        if (part.fieldname !== FILES_FIELD) {
          throw new AppError(
            400,
            'validation_error',
            `Files must be sent in the "${FILES_FIELD}" field`,
            { field: part.fieldname },
          );
        }
        try {
          files.push({ data: await part.toBuffer(), filename: part.filename });
        } catch (err) {
          if (errorCode(err) === 'FST_REQ_FILE_TOO_LARGE') {
            throw new AppError(
              413,
              'screenshot_too_large',
              `Each screenshot must be at most ${deps.config.maxScreenshotBytes} bytes`,
              { filename: part.filename },
            );
          }
          throw err;
        }
      }
    } catch (err) {
      // More file parts than the multipart `files` limit (maxScreenshots + 1).
      if (errorCode(err) === 'FST_FILES_LIMIT') {
        throw invalidScreenshotCount(deps.config.maxScreenshots);
      }
      // AppErrors and plugin errors carrying an HTTP status (e.g. parts limit 413) pass through.
      if (err instanceof AppError || hasStatusCode(err)) throw err;
      // Anything else here comes from parsing the body (busboy: missing boundary,
      // unexpected end of data, ...): nothing has been stored yet, so it is a client error.
      throw new AppError(400, 'validation_error', 'Malformed multipart body');
    }

    const view = await createUpload(deps, files);
    return reply.status(202).send(view);
  });

  app.get('/v1/uploads', async (request) => {
    const { cursor, limit } = request.query as { cursor?: unknown; limit?: unknown };
    if (cursor !== undefined && typeof cursor !== 'string') {
      throw new AppError(400, 'invalid_cursor', 'Invalid cursor');
    }
    return listUploads(deps, { limit: parseLimit(limit), ...(cursor !== undefined ? { cursor } : {}) });
  });

  app.get('/v1/uploads/:id', async (request) => getUpload(deps, uploadId(request.params)));

  app.post('/v1/uploads/:id/retry', async (request, reply) => {
    const view = await retryUpload(deps, uploadId(request.params));
    return reply.status(202).send(view);
  });
}

/** A malformed id can never match a row, so it is a 404 rather than a validation error. */
function uploadId(params: unknown): string {
  const parsed = z.uuid().safeParse((params as { id?: unknown }).id);
  if (!parsed.success) throw new AppError(404, 'not_found', 'Upload not found');
  return parsed.data;
}

function errorCode(err: unknown): unknown {
  return typeof err === 'object' && err !== null && 'code' in err ? err.code : undefined;
}

function hasStatusCode(err: unknown): boolean {
  return (
    typeof err === 'object' && err !== null && 'statusCode' in err && typeof err.statusCode === 'number'
  );
}
