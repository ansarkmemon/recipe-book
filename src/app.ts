import { STATUS_CODES } from 'node:http';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import type pg from 'pg';
import type { PgBoss } from 'pg-boss';
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { AppError } from './http/errors.js';
import type { ScreenshotStorage } from './storage/storage.js';
import { recipeRoutes } from './recipes/routes.js';
import { uploadRoutes } from './uploads/routes.js';

export interface AppDeps {
  config: Config;
  db: Db;
  pool: pg.Pool;
  boss: PgBoss;
  storage: ScreenshotStorage;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV !== 'test' });

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    }
    if ('validation' in err && err.validation) {
      return reply.status(400).send({
        error: {
          code: 'validation_error',
          message: err.message,
          details: { issues: err.validation },
        },
      });
    }
    // Body parsing failures (malformed/empty JSON, ...) are reported like schema failures.
    if (typeof err.code === 'string' && err.code.startsWith('FST_ERR_CTP_')) {
      const status = typeof err.statusCode === 'number' ? err.statusCode : 400;
      if (status === 400) {
        return reply
          .status(400)
          .send({ error: { code: 'validation_error', message: err.message } });
      }
    }
    // Fastify/plugin client errors (bad JSON 400, body too large 413, unsupported media
    // type 415, ...) keep their status; the code is derived from the status text.
    const status = typeof err.statusCode === 'number' ? err.statusCode : 500;
    if (status >= 400 && status < 500) {
      return reply.status(status).send({
        error: { code: statusCodeName(status), message: err.message },
      });
    }
    req.log.error({ err }, 'unhandled error');
    return reply
      .status(500)
      .send({ error: { code: 'internal_error', message: 'Internal server error' } });
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.status(404).send({ error: { code: 'not_found', message: 'Route not found' } }),
  );

  await app.register(multipart, {
    limits: {
      fileSize: deps.config.maxScreenshotBytes,
      // One over the max so an over-count upload is reported as a count error, not a stream error.
      files: deps.config.maxScreenshots + 1,
    },
  });
  await uploadRoutes(app, deps);
  await recipeRoutes(app, deps);

  app.get('/health', async () => {
    await deps.pool.query('SELECT 1');
    return { status: 'ok' };
  });

  return app;
}

/** 'Payload Too Large' -> 'payload_too_large'. */
function statusCodeName(status: number): string {
  return (STATUS_CODES[status] ?? 'client_error').toLowerCase().replace(/[^a-z0-9]+/g, '_');
}
