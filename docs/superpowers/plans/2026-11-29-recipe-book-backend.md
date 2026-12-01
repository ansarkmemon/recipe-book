# Recipe Book Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A TypeScript HTTP API that accepts recipe screenshots, extracts them in the background via the existing Recipe Extractor, and serves a searchable, editable recipe collection from Postgres.

**Architecture:** One package, two processes. The Fastify API stores screenshots in S3-compatible storage, writes `uploads` rows and enqueues a pg-boss job in the same DB transaction. The worker process calls the extractor's `POST /extract` and writes `recipes` rows. Recipes are a row of scalar columns plus JSONB bodies in the extractor's exact shape, with a generated `tsvector` column for ingredient/title search.

**Tech Stack:** Node 22 LTS, TypeScript (strict, ESM), Fastify 5 + @fastify/multipart, PostgreSQL 16, Drizzle ORM + drizzle-kit, `pg`, pg-boss 12, Zod 4, @aws-sdk/client-s3 + @aws-sdk/s3-request-presigner, SeaweedFS (dev), Vitest, tsx, Docker Compose. Package manager: npm.

**Spec:** `docs/superpowers/specs/2026-11-28-recipe-book-backend-design.md` — read it before starting any task.

## Global Constraints

- PostgreSQL 16 (`postgres:16` image). Search column requires ≥12.
- API routes under `/v1`, except `GET /health`.
- Every error response: `{ "error": { "code": string, "message": string, "details"?: object } }`.
- Upload limits come from config: `MAX_SCREENSHOTS` default `5`, `MAX_SCREENSHOT_BYTES` default `10485760`; allowed types `image/png`, `image/jpeg`, `image/webp`.
- Extractor call timeout: 120 s. pg-boss queue `extract-upload`: `retryLimit: 2`, `retryBackoff: true`.
- Sweeper: every 5 min (`*/5 * * * *`), marks uploads `pending`/`processing` with `updated_at` older than 15 min as `failed`, `failure_code = 'stalled'`.
- Presigned screenshot URLs: 15-minute expiry, signed against `S3_PUBLIC_ENDPOINT`.
- Recipe list: default limit 20, max 100; newest first by `(created_at desc, id desc)`; with `q`, order by rank desc then `(created_at desc, id desc)`.
- `owner_id` columns: nullable FK → `users.id`, `on delete cascade`. `recipes.upload_id`: `on delete set null`. `screenshots.upload_id`: `on delete cascade`. `user_identities.user_id`: `on delete cascade`.
- `users.email` unique, nullable, stored lowercased.
- Never invent data: store exactly what the extractor returned (nulls stay null).
- No auth, no visibility enforcement in this build. Routes never import an auth SDK.
- No test calls OpenAI or the real extractor.

## Review Focus

1. **A file that isn't really a PNG/JPEG/WebP** (HEIC photo, PDF renamed `.png`, wrong `Content-Type`) → rejected at upload with `415 unsupported_image_type`, nothing stored. Detection uses magic bytes, not the client's header. Pinned in Task 6.
2. **Zero files, six files, or a non-file form field** in `POST /v1/uploads` → `422 invalid_screenshot_count` (or `400 validation_error` for stray fields), and no storage objects or DB rows are left behind. Pinned in Task 6.
3. **Extractor returns a recipe with `title: null` and empty `ingredient_groups`** → stored, listed, fetchable; search column computes without error. Pinned in Tasks 2 and 7.
4. **Odd search text** (`"chicken -garlic"`, `'`, `the`, whitespace only, 500 chars) → never a 500; whitespace-only `q` behaves as no `q`. Pinned in Task 10.
5. **Malformed cursor or non-UUID id in a path** → `400 invalid_cursor` / `404 not_found`, never a 500. Pinned in Tasks 9 and 10.

---

## File Structure

```
package.json, tsconfig.json, vitest.config.ts, drizzle.config.ts, .env.example, .gitignore
docker-compose.yml, Dockerfile, README.md
drizzle/                         generated + custom SQL migrations
src/
  config.ts                      Zod-validated env → Config
  app.ts                         buildApp(deps): Fastify instance, error handler, routes
  server.ts                      API entry point
  worker.ts                      worker entry point (extraction handler + sweeper schedule)
  migrate.ts                     runs drizzle migrations, exits
  http/errors.ts                 AppError + error handler
  pagination.ts                  cursor encode/decode
  db/schema.ts                   Drizzle tables
  db/client.ts                   createDb(databaseUrl) → { pool, db }
  extractor/schemas.ts           Zod: Unit, Ingredient, IngredientGroup, ExtractedRecipe, Extraction
  extractor/outcome.ts           classifyExtractorResponse(status, body) → ExtractorOutcome
  extractor/client.ts            createExtractorClient(...).extract(screenshots)
  storage/storage.ts             ScreenshotStorage interface + createMemoryStorage()
  storage/s3.ts                  createS3Storage(config)
  storage/image-type.ts          detectImageType(buf)
  jobs/queue.ts                  createBoss, queue names, enqueueExtraction
  uploads/service.ts             createUpload, getUpload, listUploads, retryUpload
  uploads/routes.ts
  uploads/process-extraction.ts  processExtraction(deps, job)
  uploads/sweeper.ts             sweepStalledUploads(db, now)
  recipes/schemas.ts             RecipeUpdate Zod schema
  recipes/repository.ts          listRecipes, getRecipe, updateRecipe, deleteRecipe
  recipes/routes.ts
test/
  global-setup.ts                create test DB, run migrations
  helpers/db.ts                  testDb(), truncateAll()
  helpers/fake-extractor.ts      startFakeExtractor(handler) → { url, close }
  helpers/fixtures.ts            tiny valid PNG/JPEG/WEBP buffers, sample Extraction
  *.test.ts                      one file per src module under test
```

Shared `AppDeps` (defined in `src/app.ts`, Task 1; extended by later tasks):

```ts
export interface AppDeps {
  config: Config;
  db: Db;               // NodePgDatabase<typeof schema>
  pool: pg.Pool;
  boss: PgBoss;         // added in Task 6
  storage: ScreenshotStorage; // added in Task 6
}
```

---

### Task 1: Scaffold, config, health endpoint

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `.env.example`, `docker-compose.yml` (postgres + seaweedfs only for now), `src/config.ts`, `src/db/client.ts`, `src/http/errors.ts`, `src/app.ts`, `src/server.ts`
- Test: `test/config.test.ts`, `test/health.test.ts`, `test/global-setup.ts`, `test/helpers/db.ts`

**Interfaces:**
- Produces:
  - `loadConfig(env: NodeJS.ProcessEnv): Config` — throws `ZodError` on invalid env. `Config = { databaseUrl, extractorUrl, s3: { endpoint, publicEndpoint, bucket, accessKeyId, secretAccessKey, region }, port: number (default 3000), maxScreenshots: number (default 5), maxScreenshotBytes: number (default 10485760), extractorTimeoutMs: number (default 120000) }`.
  - `createDb(databaseUrl: string): { pool: pg.Pool; db: Db }`
  - `class AppError extends Error { constructor(statusCode: number, code: string, message: string, details?: object) }`
  - `buildApp(deps: AppDeps): Promise<FastifyInstance>` — registers error handler mapping `AppError` → its status/shape, Fastify validation errors → `400 validation_error`, anything else → `500 internal_error` (logged).
  - Test helpers: `testDb(): { pool, db }` (connects to `TEST_DATABASE_URL`), `truncateAll(pool)`.

- [ ] **Step 1: Initialise the project.** `npm init -y`, `"type": "module"`, scripts: `dev` (`tsx watch src/server.ts`), `worker` (`tsx src/worker.ts`), `build` (`tsc -p .`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`), `db:generate` (`drizzle-kit generate`), `db:migrate` (`tsx src/migrate.ts`). Install runtime deps: `fastify @fastify/multipart drizzle-orm pg pg-boss zod @aws-sdk/client-s3 @aws-sdk/s3-request-presigner`; dev deps: `typescript tsx vitest drizzle-kit @types/pg @types/node`. `tsconfig`: `strict`, `module`/`moduleResolution` `NodeNext`, `target` `ES2023`, `outDir` `dist`. `vitest.config.ts`: `globalSetup: './test/global-setup.ts'`, `fileParallelism: false` (tests share one DB).

- [ ] **Step 2: Compose for dev dependencies.** `docker-compose.yml` with `postgres` (`postgres:16`, user/pass/db `recipe_book`, host port 5433, named volume) and `seaweedfs` (`chrislusf/seaweedfs:4.54`, `server -s3 -dir=/data`, S3 on 8333, credentials `dev`/`dev`). `.env.example` lists every config var with local values; `TEST_DATABASE_URL=postgres://recipe_book:recipe_book@localhost:5433/recipe_book_test`. Run `docker compose up -d postgres seaweedfs`; expected: both healthy.

- [ ] **Step 3: Write failing tests.**

```ts
// test/config.test.ts
const base = { DATABASE_URL: 'postgres://x', EXTRACTOR_URL: 'http://e:8000',
  S3_ENDPOINT: 'http://seaweedfs:8333', S3_PUBLIC_ENDPOINT: 'http://localhost:8333',
  S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', S3_REGION: 'us-east-1' };
test('applies defaults', () => {
  const c = loadConfig(base);
  expect(c.port).toBe(3000); expect(c.maxScreenshots).toBe(5);
  expect(c.maxScreenshotBytes).toBe(10485760); expect(c.extractorTimeoutMs).toBe(120000);
});
test('rejects missing EXTRACTOR_URL', () => {
  const { EXTRACTOR_URL, ...rest } = base;
  expect(() => loadConfig(rest)).toThrow();
});
test('parses numeric overrides', () => {
  expect(loadConfig({ ...base, MAX_SCREENSHOTS: '3' }).maxScreenshots).toBe(3);
});

// test/health.test.ts — buildApp with the test DB; storage/boss not needed yet
test('GET /health returns ok when DB reachable', async () => {
  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(200); expect(res.json()).toEqual({ status: 'ok' });
});
test('unknown route returns error shape', async () => {
  const res = await app.inject({ method: 'GET', url: '/v1/nope' });
  expect(res.statusCode).toBe(404);
  expect(res.json()).toEqual({ error: { code: 'not_found', message: expect.any(String) } });
});
```

`test/global-setup.ts`: connect to the `postgres` maintenance DB from `TEST_DATABASE_URL`, `CREATE DATABASE recipe_book_test` if missing. (Migrations are added in Task 2.)

- [ ] **Step 4: Run** `npm test`. Expected: FAIL (modules not found).

- [ ] **Step 5: Implement** `src/config.ts`, `src/db/client.ts`, `src/http/errors.ts`, `src/app.ts` (health runs `SELECT 1`; `setNotFoundHandler` returns the error shape with code `not_found`), `src/server.ts` (load config, create db, build app, listen on `0.0.0.0:port`, close pool on SIGTERM).

- [ ] **Step 6: Run** `npm test && npm run typecheck`. Expected: all PASS, no type errors.

- [ ] **Step 7: Commit** — `git add -A && git commit -m "feat: scaffold Fastify app with config and health check"`

---

### Task 2: Database schema and migrations

**Files:**
- Create: `drizzle.config.ts`, `src/db/schema.ts`, `src/migrate.ts`, `drizzle/0000_*.sql` (generated), `drizzle/0001_recipe_search.sql` (custom)
- Modify: `test/global-setup.ts` (run migrations after creating DB), `test/helpers/db.ts` (`truncateAll` truncates `users, uploads, recipes` with `CASCADE`, plus `pgboss` schema jobs if it exists)
- Test: `test/schema.test.ts`

**Interfaces:**
- Produces (`src/db/schema.ts`): Drizzle tables `users`, `userIdentities`, `uploads`, `screenshots`, `recipes`; pg enum `uploadStatus` = `'pending' | 'processing' | 'succeeded' | 'no_recipe' | 'failed'`; exported row types `UploadRow`, `ScreenshotRow`, `RecipeRow`. Columns exactly as in spec "Data model" (camelCase in TS, snake_case in SQL). `recipes.search` is **not** in the Drizzle table definition (raw SQL only). JSONB columns typed with `.$type<IngredientGroup[]>()` / `.$type<string[]>()` (types from Task 3; until then declare them locally in schema and move in Task 3).
- `runMigrations(databaseUrl: string): Promise<void>` in `src/migrate.ts` using `drizzle-orm/node-postgres/migrator`, folder `./drizzle`; the file also runs it when executed directly.

- [ ] **Step 1: Write failing tests** (`test/schema.test.ts`, raw SQL via `pool.query` where Drizzle can't reach `search`):

```ts
test('search stems english ingredient names', async () => {
  // insert recipe with ingredient name 'Cherry Tomatoes', title null
  const r = await pool.query(`SELECT id FROM recipes WHERE search @@ websearch_to_tsquery('english','tomato')`);
  expect(r.rowCount).toBe(1);
});
test('search matches non-english names exactly via simple config', async () => {
  // ingredient 'pollo'
  const r = await pool.query(`SELECT id FROM recipes WHERE search @@ websearch_to_tsquery('simple','pollo')`);
  expect(r.rowCount).toBe(1);
});
test('search recomputes on update', async () => { /* rename ingredient 'chiken'→'chicken', query 'chicken' → 1 row */ });
test('null title and empty ingredient_groups insert fine', async () => { /* search IS NOT NULL */ });
test('users.email is unique', async () => { /* second insert same email rejects with code 23505 */ });
test('users.email allows multiple nulls', async () => {});
test('deleting a user cascades to uploads and recipes', async () => {});
test('deleting an upload sets recipes.upload_id null and deletes screenshots', async () => {});
test('user_identities primary key is (provider, provider_user_id)', async () => { /* duplicate → 23505 */ });
```

- [ ] **Step 2: Run** `npx vitest run test/schema.test.ts`. Expected: FAIL (relations missing).

- [ ] **Step 3: Implement `src/db/schema.ts`.** Index `(created_at desc, id desc)` on `recipes` and `uploads`; index on `user_identities.user_id`; index on `screenshots(upload_id, position)` unique. `users.email` unique. Timestamps `timestamptz` default `now()`.

- [ ] **Step 4: Generate migrations.** `npm run db:generate` → `drizzle/0000_*.sql`. Then `npx drizzle-kit generate --custom --name recipe_search` and write in it the `ALTER TABLE recipes ADD COLUMN search tsvector GENERATED ALWAYS AS (...) STORED` expression verbatim from spec "Search column", followed by `CREATE INDEX recipes_search_idx ON recipes USING GIN (search);`.

- [ ] **Step 5: Implement `src/migrate.ts`; call `runMigrations(TEST_DATABASE_URL)` from `test/global-setup.ts`.**

- [ ] **Step 6: Run** `npm test`. Expected: PASS.

- [ ] **Step 7: Commit** — `git commit -m "feat: add database schema, search column and migrations"`

---

### Task 3: Extractor schemas and outcome classification

**Files:**
- Create: `src/extractor/schemas.ts`, `src/extractor/outcome.ts`, `test/helpers/fixtures.ts`
- Modify: `src/db/schema.ts` (import JSONB types from `src/extractor/schemas.ts`)
- Test: `test/extractor-outcome.test.ts`

**Interfaces:**
- Produces (`schemas.ts`): Zod schemas + inferred types `Unit` (the 20 values from `recipe-extractor-new/src/recipe_extractor/models.py`, in that order), `Ingredient { quantity: number|null; quantity_max: number|null; unit: Unit|null; name: string; preparation: string|null; original_text: string }`, `IngredientGroup { name: string|null; ingredients: Ingredient[] }`, `ExtractedRecipe` (all `Recipe` fields from `models.py`: title, description, servings, prep_minutes, cook_minutes, total_minutes, ingredient_groups, steps, notes, source, warnings), `Extraction { recipes: ExtractedRecipe[]; warnings: string[]; no_recipe_reason: string|null }`. Keys stay snake_case to match the wire format.
- Produces (`outcome.ts`):

```ts
export type ExtractorOutcome =
  | { kind: 'success'; extraction: Extraction }
  | { kind: 'no_recipe'; reason: string | null }
  | { kind: 'transient'; code: string }   // retry
  | { kind: 'permanent'; code: string };  // fail now
export function classifyExtractorResponse(status: number, body: unknown): ExtractorOutcome;
```

- [ ] **Step 1: Write failing tests** — table-driven:

| status | body | expected |
|---|---|---|
| 200 | valid fixture `Extraction` | `success`, extraction deep-equals fixture |
| 200 | `{ recipes: [{ title: 1 }] }` | `permanent`, `invalid_extractor_response` |
| 200 | `'not json'` (string) | `permanent`, `invalid_extractor_response` |
| 422 | `{ detail: { code: 'no_recipe_found', reason: 'A cat' } }` | `no_recipe`, `'A cat'` |
| 422 | `{ detail: { code: 'invalid_screenshot_count', max: 5 } }` | `permanent`, `invalid_screenshot_count` |
| 422 | `{ detail: [{ loc: ['body','files'], msg: 'Field required' }] }` | `permanent`, `extractor_error_422` |
| 415 | `{ detail: { code: 'unsupported_image_type' } }` | `permanent`, `unsupported_image_type` |
| 413 | `{ detail: { code: 'screenshot_too_large' } }` | `permanent`, `screenshot_too_large` |
| 502 | `{ detail: { code: 'extraction_failed' } }` | `transient`, `extraction_failed` |
| 503 | `null` | `transient`, `extractor_error_503` |
| 404 | `{}` | `permanent`, `extractor_error_404` |

Also: a fixture recipe with `title: null`, `ingredient_groups: []` parses as `success`.

- [ ] **Step 2: Run** `npx vitest run test/extractor-outcome.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** both files. Rule: 200 → parse or `invalid_extractor_response`; `status >= 500` → `transient` with `detail.code` if string else `extractor_error_<status>`; other statuses → `no_recipe` if `detail.code === 'no_recipe_found'`, else `permanent` with `detail.code` if string else `extractor_error_<status>`.
- [ ] **Step 4: Run** tests. Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: extractor response schemas and outcome classification"`

---

### Task 4: Extractor HTTP client

**Files:**
- Create: `src/extractor/client.ts`, `test/helpers/fake-extractor.ts`
- Test: `test/extractor-client.test.ts`

**Interfaces:**
- Consumes: `classifyExtractorResponse` (Task 3).
- Produces:

```ts
export interface ScreenshotInput { data: Buffer; contentType: string; filename: string }
export interface ExtractorClient { extract(screenshots: ScreenshotInput[]): Promise<ExtractorOutcome> }
export function createExtractorClient(opts: { baseUrl: string; timeoutMs: number }): ExtractorClient;
// test helper
export function startFakeExtractor(handler: (req: http.IncomingMessage, body: Buffer) =>
  { status: number; json?: unknown; raw?: string; delayMs?: number }): Promise<{ url: string; close(): Promise<void>; calls: number }>;
```

- [ ] **Step 1: Write failing tests:**
  - sends `multipart/form-data` to `POST {baseUrl}/extract` with one `files` part per screenshot **in input order** (fake asserts part filenames order `['a.png','b.png']`).
  - 200 valid body → `{ kind: 'success' }`.
  - 422 no_recipe → `{ kind: 'no_recipe', reason }`.
  - non-JSON 200 body → `{ kind: 'permanent', code: 'invalid_extractor_response' }`.
  - response slower than `timeoutMs: 100` → `{ kind: 'transient', code: 'extractor_timeout' }`.
  - nothing listening (`http://127.0.0.1:1`) → `{ kind: 'transient', code: 'extractor_unreachable' }`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with global `fetch`, `FormData` + `Blob`, `AbortSignal.timeout(timeoutMs)`. Body: read text, `JSON.parse` in try (fall back to the raw string), then `classifyExtractorResponse`. Abort/timeout error → `extractor_timeout`; other fetch errors → `extractor_unreachable`. The client never throws.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: extractor HTTP client"`

---

### Task 5: Screenshot storage and image type detection

**Files:**
- Create: `src/storage/storage.ts`, `src/storage/s3.ts`, `src/storage/image-type.ts`
- Modify: `test/helpers/fixtures.ts` (add minimal valid `PNG`, `JPEG`, `WEBP` buffers and a `PDF` buffer)
- Test: `test/image-type.test.ts`, `test/s3-storage.test.ts`

**Interfaces:**
- Produces:

```ts
export interface ScreenshotStorage {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(keys: string[]): Promise<void>;
  presignGet(key: string): Promise<string>;   // 15-minute expiry
  ensureBucket(): Promise<void>;
}
export function createMemoryStorage(): ScreenshotStorage & { keys(): string[] };  // presignGet → `memory://${key}`
export function createS3Storage(s3: Config['s3']): ScreenshotStorage;
export function detectImageType(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null;
```

- [ ] **Step 1: Write failing tests:**
  - `detectImageType`: PNG/JPEG/WEBP fixtures → their types; PDF, empty buffer, 3-byte buffer, `RIFF....WAVE` → `null`.
  - S3 (against local SeaweedFS, bucket `recipe-book-test`): `ensureBucket` twice is fine; `put` then `get` round-trips bytes; `presignGet` URL starts with `S3_PUBLIC_ENDPOINT` and `fetch(url)` returns 200 with the same bytes; `delete` then `get` rejects.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Magic bytes: PNG `89 50 4E 47 0D 0A 1A 0A`; JPEG `FF D8 FF`; WebP `RIFF` at 0 and `WEBP` at 8. S3: two `S3Client`s, both `forcePathStyle: true` — one on `endpoint` for I/O, one on `publicEndpoint` used only by `getSignedUrl(..., { expiresIn: 900 })`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: screenshot storage and image type detection"`

---

### Task 6: Create upload endpoint and job queue

**Files:**
- Create: `src/jobs/queue.ts`, `src/uploads/service.ts` (`createUpload` only), `src/uploads/routes.ts` (`POST /v1/uploads` only)
- Modify: `src/app.ts` (register `@fastify/multipart`, uploads routes; `AppDeps` gains `boss`, `storage`), `src/server.ts` (create boss, S3 storage, `ensureBucket`)
- Test: `test/uploads-create.test.ts`

**Interfaces:**
- Consumes: `ScreenshotStorage`, `detectImageType` (Task 5); schema (Task 2).
- Produces:

```ts
// jobs/queue.ts
export const EXTRACT_QUEUE = 'extract-upload';
export const SWEEP_QUEUE = 'sweep-stalled-uploads';
export async function createBoss(databaseUrl: string, opts?: { retryDelaySeconds?: number }): Promise<PgBoss>;
// start() + createQueue(EXTRACT_QUEUE, { retryLimit: 2, retryBackoff: true, expireInSeconds: 180, retryDelay: opts?.retryDelaySeconds }) + createQueue(SWEEP_QUEUE)
// tests pass retryDelaySeconds: 0 so retries run immediately
export async function enqueueExtraction(boss: PgBoss, uploadId: string, client?: pg.PoolClient): Promise<void>;
// when client given: send with { db: { executeSql: (text, values) => client.query(text, values) } }

// uploads/service.ts
export interface IncomingFile { data: Buffer; filename: string }
export async function createUpload(deps: AppDeps, files: IncomingFile[]): Promise<UploadView>;
export interface UploadView {
  id: string; status: UploadRow['status']; failureCode: string | null; noRecipeReason: string | null;
  warnings: string[]; attempts: number; createdAt: string; updatedAt: string;
  screenshots: { id: string; position: number; url: string }[]; recipeIds: string[];
}
```

- [ ] **Step 1: Write failing tests** (`buildApp` with test DB, real pg-boss on the test DB, `createMemoryStorage()`; build multipart bodies with `FormData` → `Request` → buffer + headers for `app.inject`):
  - 2 PNGs → `202`; body is `UploadView` with `status: 'pending'`, 2 screenshots at positions 0,1 in submitted order, `recipeIds: []`; 2 objects in storage; exactly one job in `extract-upload` with `data.uploadId === id` (`boss.fetch(EXTRACT_QUEUE)`).
  - 0 files → `422 invalid_screenshot_count`; 6 files (with `maxScreenshots: 5`) → `422 invalid_screenshot_count`, `details: { max: 5 }`. Storage empty, no `uploads` rows.
  - PDF bytes sent as `image/png` → `415 unsupported_image_type`, `details: { filename }`; storage empty, no rows.
  - HEIC-like random bytes → `415`.
  - file larger than `maxScreenshotBytes` (set to 1024 in test config) → `413 screenshot_too_large`; storage empty.
  - a non-file text field `foo=bar` → `400 validation_error`.
  - storage failure mid-upload (memory storage wrapper whose `put` throws on the 2nd file) → `500 internal_error`; no `uploads` row; the 1st object was deleted.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Route reads all parts with `request.parts()` and `toBuffer()`; multipart limits `{ fileSize: maxScreenshotBytes, files: maxScreenshots + 1 }`; translate `FST_REQ_FILE_TOO_LARGE` → 413. Validate everything (count, magic bytes, size) **before** writing anything. Then: `put` each file at key `uploads/{uploadId}/{position}.{ext}` with the **detected** content type → `pool.connect()`, `BEGIN`, insert upload + screenshots via `drizzle(client, { schema })`, `enqueueExtraction(boss, id, client)`, `COMMIT`; on error `ROLLBACK` and `storage.delete(keys)`. Upload id is generated in app code (`crypto.randomUUID()`) so keys can be built before the insert.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: POST /v1/uploads stores screenshots and enqueues extraction"`

---

### Task 7: Extraction job processor

**Files:**
- Create: `src/uploads/process-extraction.ts`
- Test: `test/process-extraction.test.ts`

**Interfaces:**
- Consumes: `ExtractorClient` (Task 4), `ScreenshotStorage` (Task 5), schema (Task 2).
- Produces:

```ts
export interface ExtractionJob { data: { uploadId: string }; retryCount: number; retryLimit: number }
export interface ProcessDeps { db: Db; storage: ScreenshotStorage; extractor: ExtractorClient; log: Pick<Console, 'info' | 'warn' | 'error'> }
export async function processExtraction(deps: ProcessDeps, job: ExtractionJob): Promise<void>;
// throws only to request a pg-boss retry (transient outcome with retries left)
```

- [ ] **Step 1: Write failing tests** (real DB, memory storage, stub `ExtractorClient` returning canned outcomes; seed an upload with 2 screenshots):
  - success with 2 recipes → upload `succeeded`, `warnings` = extraction warnings, `attempts` 1; 2 `recipes` rows with `upload_id` set, JSONB equal to extracted values, `edited false`, `private false`, recipe-level `warnings` stored.
  - extractor receives screenshots in `position` order with their stored bytes.
  - recipe with `title: null`, `ingredient_groups: []` → stored with `title` null.
  - `no_recipe` → status `no_recipe`, `no_recipe_reason` set, no recipes, does not throw.
  - `permanent` → status `failed`, `failure_code` = code, does not throw.
  - `transient` with `retryCount 0, retryLimit 2` → throws; status `processing`, `attempts` 1.
  - `transient` with `retryCount 2, retryLimit 2` → status `failed`, `failure_code` = code, does not throw.
  - running the same success job twice → still exactly 2 recipes (idempotency).
  - upload already `failed` by the sweeper, then success arrives → status `succeeded`, recipes written.
  - unknown `uploadId` → logs warning, returns without throwing.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Start: `UPDATE uploads SET status='processing', attempts=attempts+1, updated_at=now() WHERE id=$1 AND status<>'succeeded' RETURNING` — no row → return. Write outcomes in a transaction that first does `SELECT status FROM uploads WHERE id=$1 FOR UPDATE` and returns early if `succeeded`; success inserts recipes and sets `succeeded`, clearing `failure_code`/`no_recipe_reason`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: extraction job processor"`

---

### Task 8: Stalled-upload sweeper and worker entry point

**Files:**
- Create: `src/uploads/sweeper.ts`, `src/worker.ts`
- Test: `test/sweeper.test.ts`, `test/worker-e2e.test.ts`

**Interfaces:**
- Consumes: `createBoss`, `EXTRACT_QUEUE`, `SWEEP_QUEUE` (Task 6); `processExtraction` (Task 7); `createExtractorClient` (Task 4).
- Produces:
  - `sweepStalledUploads(db: Db, now?: Date): Promise<number>` — returns count marked failed.
  - `startWorker(deps: { config: Config; db: Db; boss: PgBoss; storage: ScreenshotStorage; extractor: ExtractorClient }): Promise<void>` — `boss.work(EXTRACT_QUEUE, { includeMetadata: true }, async ([job]) => processExtraction(...))`; `boss.schedule(SWEEP_QUEUE, '*/5 * * * *')`; `boss.work(SWEEP_QUEUE, ...)`. `src/worker.ts` calls it when run directly and stops boss on SIGTERM.

- [ ] **Step 1: Write failing tests:**
  - sweeper: uploads `pending` updated 16 min ago, `processing` updated 16 min ago, `processing` updated 5 min ago, `failed` updated 1 h ago, `succeeded` 1 h ago → returns 2; those two become `failed`/`stalled`; others unchanged.
  - worker e2e: start fake extractor returning a valid 1-recipe extraction; `startWorker` with real boss + memory storage; `POST /v1/uploads` via `app.inject` with one PNG; poll `uploads` (≤10 s, 100 ms interval) until `succeeded`; exactly 1 recipe exists. Second e2e: fake returns 502 → after retries upload ends `failed`/`extraction_failed` and fake saw 3 calls (boss created with `retryDelaySeconds: 0`).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Sweeper is a single `UPDATE ... WHERE status IN ('pending','processing') AND updated_at < $now - interval '15 minutes'`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: worker process with stalled-upload sweeper"`

---

### Task 9: Upload read and retry endpoints

**Files:**
- Create: `src/pagination.ts`
- Modify: `src/uploads/service.ts` (add `getUpload`, `listUploads`, `retryUpload`), `src/uploads/routes.ts`
- Test: `test/pagination.test.ts`, `test/uploads-read.test.ts`

**Interfaces:**
- Produces:

```ts
// pagination.ts — opaque base64url(JSON) cursors
export interface Cursor { createdAt: string; id: string; rank?: number }
export function encodeCursor(c: Cursor): string;
export function decodeCursor(s: string): Cursor;   // throws AppError(400, 'invalid_cursor', ...)
export function parseLimit(raw: unknown): number;  // default 20, clamp 1..100, non-numeric → AppError(400,'validation_error')

// uploads/service.ts
export async function getUpload(deps: AppDeps, id: string): Promise<UploadView>;          // AppError(404,'not_found')
export async function listUploads(deps: AppDeps, opts: { cursor?: string; limit: number }): Promise<{ items: UploadView[]; nextCursor: string | null }>;
export async function retryUpload(deps: AppDeps, id: string): Promise<UploadView>;        // AppError(409,'invalid_state') unless failed|no_recipe
```

Routes: `GET /v1/uploads?cursor&limit` → `{ items, nextCursor }`; `GET /v1/uploads/:id`; `POST /v1/uploads/:id/retry` → `202`.

- [ ] **Step 1: Write failing tests:**
  - pagination: round-trip; `decodeCursor('garbage')`, `decodeCursor(base64url('{"x":1}'))` → `invalid_cursor`; `parseLimit(undefined)=20`, `parseLimit('500')=100`, `parseLimit('0')=1`, `parseLimit('abc')` throws.
  - `GET /v1/uploads/:id` returns screenshots ordered by position with `url` from `presignGet`, and `recipeIds` of recipes it produced.
  - `GET /v1/uploads/not-a-uuid` → `404 not_found`; random UUID → `404`.
  - list: 25 uploads, `limit=10` → pages of 10/10/5, no duplicates, newest first, last `nextCursor` null; `cursor=garbage` → `400 invalid_cursor`.
  - retry from `failed` → `202`, status `pending`, `failure_code` null, a new job enqueued; from `no_recipe` → `202`; from `succeeded`/`pending`/`processing` → `409 invalid_state`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Validate `:id` with `z.uuid()`; invalid → `404 not_found`. Keyset query: `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT limit+1`. Retry: conditional `UPDATE ... WHERE status IN ('failed','no_recipe')` and enqueue in one transaction (same pattern as Task 6).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: upload read and retry endpoints"`

---

### Task 10: Recipe endpoints (list/search, get, edit, delete)

**Files:**
- Create: `src/recipes/schemas.ts`, `src/recipes/repository.ts`, `src/recipes/routes.ts`
- Modify: `src/app.ts` (register recipe routes)
- Test: `test/recipes.test.ts`

**Interfaces:**
- Consumes: `IngredientGroupSchema` (Task 3), pagination (Task 9).
- Produces:

```ts
export const RecipeUpdateSchema; // z.object, strict: title, description, servings: string|null; prep_minutes, cook_minutes, total_minutes: int>=0|null;
                                 // source: string|null; ingredient_groups: IngredientGroup[]; steps, notes: string[]; private: boolean. All required.
export interface RecipeSummary { id: string; title: string|null; servings: string|null; prepMinutes: number|null; cookMinutes: number|null;
  totalMinutes: number|null; source: string|null; thumbnailUrl: string|null; createdAt: string }
export interface RecipeDetail extends RecipeSummary { description: string|null; ingredientGroups: IngredientGroup[]; steps: string[];
  notes: string[]; warnings: string[]; private: boolean; edited: boolean; uploadId: string|null; updatedAt: string;
  screenshots: { id: string; position: number; url: string }[] }
export async function listRecipes(deps: AppDeps, opts: { q?: string; cursor?: string; limit: number }): Promise<{ items: RecipeSummary[]; nextCursor: string|null }>;
export async function getRecipe(deps: AppDeps, id: string): Promise<RecipeDetail>;
export async function updateRecipe(deps: AppDeps, id: string, body: RecipeUpdate): Promise<RecipeDetail>;
export async function deleteRecipe(deps: AppDeps, id: string): Promise<void>;
```

Routes: `GET /v1/recipes`, `GET /v1/recipes/:id`, `PUT /v1/recipes/:id`, `DELETE /v1/recipes/:id` → `204`. Request body for PUT uses snake_case keys (matching the extractor's shape); responses use camelCase (chosen convention: JSON responses are camelCase; ingredient objects inside `ingredientGroups` keep the extractor's snake_case keys since they are stored verbatim).

- [ ] **Step 1: Write failing tests** (seed recipes directly in DB):
  - list without `q`: newest first, pagination 3 pages as in Task 9, `thumbnailUrl` = presigned URL of the upload's position-0 screenshot, `null` when `upload_id` is null.
  - `q=tomato` matches recipe with ingredient "Cherry Tomatoes"; `q=pollo` matches "pollo"; `q=chicken garlic` matches only the recipe with both; title match ranks above ingredient-only match.
  - `q` pagination with `limit=1` across 3 matches returns all 3, no duplicates.
  - odd `q` values — `"chicken -garlic"`, `'`, `the`, `"a".repeat(500)` → `200`; `q='   '` → same result as no `q`.
  - `GET /v1/recipes/:id` returns detail with screenshots; bad uuid → `404`.
  - `PUT` valid body → `200`, fields replaced, `edited: true`, `updatedAt` advanced; afterwards `q=chicken` finds it when an ingredient was renamed from "chiken" to "chicken".
  - `PUT` with unknown unit `"bucket"`, negative minutes, missing `steps`, or extra key `warnings` → `400 validation_error`; recipe unchanged.
  - `PUT` unknown id → `404`.
  - `DELETE` → `204`; then `GET` → `404`; the upload and its screenshots still exist.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Search via raw SQL with Drizzle `sql` template:

```sql
WITH q AS (SELECT websearch_to_tsquery('english', $q) || websearch_to_tsquery('simple', $q) AS tsq)
SELECT r.*, ts_rank(r.search, q.tsq) AS rank FROM recipes r, q
WHERE r.search @@ q.tsq
  AND ($cursor IS NULL OR (ts_rank(r.search, q.tsq), r.created_at, r.id) < ($rank, $createdAt, $id))
ORDER BY rank DESC, r.created_at DESC, r.id DESC LIMIT $limit + 1
```

Trim `q`; empty → plain keyset list. Store `rank` as `real` in the cursor (compare as `real` cast both sides to avoid float drift: `ts_rank(...)::real`). Thumbnail: one query for position-0 screenshots of the page's `upload_id`s, then `presignGet` each.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `git commit -m "feat: recipe list, search, detail, edit and delete endpoints"`

---

### Task 11: Containerise and document

**Files:**
- Create: `Dockerfile`, `README.md`
- Modify: `docker-compose.yml` (add `migrate`, `api`, `worker`, `extractor`), `.env.example`

**Interfaces:**
- Consumes: `src/server.ts`, `src/worker.ts`, `src/migrate.ts`.

- [ ] **Step 1: Dockerfile.** Multi-stage `node:22-slim`: build with `npm ci && npm run build`; runtime copies `dist`, `drizzle/`, prod `node_modules`. Default `CMD ["node","dist/server.js"]`.
- [ ] **Step 2: Compose.** `migrate` (same image, `node dist/migrate.js`, depends on healthy postgres); `api` (port 3000) and `worker` (`node dist/worker.js`) depend on `migrate` `service_completed_successfully` and seaweedfs; `extractor` builds from `../recipe-extractor-new`, `env_file: ../recipe-extractor-new/.env`, port 8000. In-compose env: `EXTRACTOR_URL=http://extractor:8000`, `S3_ENDPOINT=http://seaweedfs:8333`, `S3_PUBLIC_ENDPOINT=http://localhost:8333`. Postgres gets a `pg_isready` healthcheck.
- [ ] **Step 3: README.** Prereqs, `cp .env.example .env`, `docker compose up --build`, running tests (`docker compose up -d postgres seaweedfs && npm test`), endpoint table copied from the spec, and a note that the API must not be exposed publicly until auth exists.
- [ ] **Step 4: Smoke test.** `docker compose up --build -d`; `curl -F files=@../recipe-extractor-new/tests/fixtures/coffee/<screenshot>.png localhost:3000/v1/uploads` → `202`; poll `GET /v1/uploads/:id` until `succeeded` (needs a real `OPENAI_API_KEY` in the extractor's `.env`; if absent, expect `failed` with `extraction_failed` after 3 attempts — record which happened); `GET /v1/recipes?q=coffee` returns it; open its `thumbnailUrl` in a browser.
- [ ] **Step 5: Run** `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** — `git commit -m "chore: dockerfile, full compose stack and README"`
