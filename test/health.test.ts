import type { FastifyInstance } from 'fastify';
import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildApp } from '../src/app.js';
import { createBoss } from '../src/jobs/queue.js';
import { createMemoryStorage } from '../src/storage/storage.js';
import { testConfig } from './helpers/config.js';
import { testDb } from './helpers/db.js';

let app: FastifyInstance;
let boss: PgBoss;
const { pool, db } = testDb();

beforeAll(async () => {
  boss = await createBoss(testConfig().databaseUrl, { extractorTimeoutMs: testConfig().extractorTimeoutMs });
  app = await buildApp({ config: testConfig(), db, pool, boss, storage: createMemoryStorage() });
});

afterAll(async () => {
  await app.close();
  await boss.stop({ graceful: false });
  await pool.end();
});

test('GET /health returns ok when DB reachable', async () => {
  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: 'ok' });
});

test('unknown route returns error shape', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/nope' });
  expect(res.statusCode).toBe(404);
  expect(res.json()).toEqual({ error: { code: 'not_found', message: expect.any(String) } });
});

test('malformed JSON body is 400 validation_error with the error shape', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/uploads',
    headers: { 'content-type': 'application/json' },
    payload: '{"oops":',
  });
  expect(res.statusCode).toBe(400);
  expect(res.json()).toEqual({ error: { code: 'validation_error', message: expect.any(String) } });
});

test('unsupported content type keeps 415 with the error shape', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/uploads',
    headers: { 'content-type': 'application/xml' },
    payload: '<a/>',
  });
  expect(res.statusCode).toBe(415);
  expect(res.json()).toEqual({
    error: { code: 'unsupported_media_type', message: expect.any(String) },
  });
});

test('oversized JSON body keeps 413 with the error shape', async () => {
  const res = await app.inject({
    method: 'POST',
    url: '/v1/uploads',
    headers: { 'content-type': 'application/json' },
    payload: JSON.stringify({ pad: 'x'.repeat(1_100_000) }),
  });
  expect(res.statusCode).toBe(413);
  expect(res.json()).toEqual({ error: { code: 'payload_too_large', message: expect.any(String) } });
});
