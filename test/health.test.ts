import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildApp } from '../src/app.js';
import { testConfig } from './helpers/config.js';
import { testDb } from './helpers/db.js';

let app: FastifyInstance;
const { pool, db } = testDb();

beforeAll(async () => {
  app = await buildApp({ config: testConfig(), db, pool });
});

afterAll(async () => {
  await app.close();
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
