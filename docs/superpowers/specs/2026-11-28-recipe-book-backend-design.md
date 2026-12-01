# Recipe Book Backend — Design

Date: 2026-11-28
Status: Approved 2026-11-29

## Intent

People find recipes online (social posts, chats, web pages) and screenshot them. The
recipe book lets a user upload those screenshots and get back a browsable, searchable,
editable collection of structured recipes: ingredients with quantities and units, ordered
steps, times, servings, source.

This repo is the backend for that app. The client (mobile or web) is not decided yet, so
the backend is a plain JSON HTTP API with no client-specific assumptions.

The structured data comes from the existing **Recipe Extractor** service
(`recipe-extractor-new`, Python/FastAPI), which sends screenshots to an OpenAI vision model.
The recipe book owns everything around it: storing screenshots, tracking extraction
progress, persisting recipes, search, and edits.

## Goals

- Upload 1–5 screenshots in one request; get a response immediately, with extraction
  finishing in the background.
- See the status of each upload: processing, done, no recipe found, failed. Retry failed ones.
- One upload can produce zero, one, or several recipes (the extractor supports this).
- List and browse recipes, newest first, paginated.
- Search recipes by ingredient (and title).
- View a single recipe in full, including links to its source screenshots.
- Edit any part of a recipe. Delete a recipe.
- Keep the original screenshots so they can be shown and re-extracted later.

## Non-goals (for now)

- Authentication and login. The `users` and `user_identities` tables and `owner_id`
  foreign keys ship now; the Clerk auth plugin does not (see "Prepared for accounts").
- Enforcing visibility. The `private` flag and owner column exist in the schema but are
  not enforced until auth is turned on.
- "Cook with what I have" queries (recipes containing only a given set of ingredients).
- Unit conversion, scaling servings, nutrition, meal planning, shopping lists.
- Translating ingredient names across languages.
- Changes to the extractor service.
- Public internet exposure. Until accounts exist the API runs locally or on a private network only, so there is no API key, rate limiting or upload quota. Exposing it publicly requires adding at least a shared key and rate limit first. (User decision)
- Search for non-Latin scripts (Chinese, Japanese, Thai) and accent-insensitive matching. Recipes are mostly English for now; `pg_trgm` and `unaccent` can be added later. (User decision)
- Re-extracting an upload that already succeeded. Screenshots are kept so this can be added later; it will need a policy for edited recipes. (Claude's call)
- Real thumbnails. List items link to the original screenshot for now; thumbnails can be generated later with `sharp`. (Claude's call)

## Anti-goals

- Losing a user's upload. If extraction fails, the screenshots and the failure are kept
  and the upload can be retried. Nothing is silently dropped.
- Inventing data. The backend stores what the extractor returned and what the user edited;
  it never fills gaps on its own.
- Blocking an HTTP request on the vision model.

## Constraints

- TypeScript, Node.
- Must work with the extractor as it is today:
  - `POST /extract`, multipart field `files`, 1–5 images, `image/png|jpeg|webp`, ≤10 MB each.
  - 200 → `Extraction { recipes: Recipe[], warnings: string[], no_recipe_reason: string|null }`.
  - 422 `{detail:{code:"no_recipe_found", reason}}`, 422 `invalid_screenshot_count`,
    415 `unsupported_image_type`, 413 `screenshot_too_large`, 502 `extraction_failed`.
  - Schema in `recipe-extractor-new/src/recipe_extractor/models.py`; vocabulary in its `CONTEXT.md`.
- Local dev via Docker Compose, matching the extractor.

## Approaches considered

**A. Recipe row + JSONB body (chosen).** Scalar fields (title, times, servings, source,
`private`, owner) are columns. `ingredient_groups`, `steps`, `notes`, `warnings` are JSONB
in the extractor's exact shape. A generated `tsvector` column over ingredient names (plus
title) gives indexed ingredient search that updates itself on every edit. Edits replace the
document, matching what an edit screen sends.

**B. Fully normalized tables** (recipes, ingredient_groups, ingredients, steps). More
precise ingredient queries, but every edit must diff and reorder child rows. More code for
a benefit not needed now. If "cook with what I have" is wanted later, a derived
`recipe_ingredients` table rebuilt on save gives B's query power without B's edit cost.

**C. Document database (MongoDB).** Simple edits, but the upcoming owner/visibility rules
are relational, and Postgres JSONB already gives document flexibility.

Chosen: **A**, by the user, after confirming ingredient filtering via the generated search
column covers their needs.

## Decided stack

| Concern | Choice | Notes |
|---|---|---|
| Runtime / language | Node (LTS), TypeScript, strict mode | |
| HTTP framework | Fastify | Proposed by Claude; user did not object |
| Database | PostgreSQL 16+ (`postgres:16` in Compose) | Discussed and accepted; ≥12 needed for the jsonpath search column |
| ORM / migrations | Drizzle ORM + drizzle-kit | |
| Background jobs | pg-boss (Postgres-backed queue) | No Redis; jobs survive restarts; retries |
| Validation | Zod (shared by request validation and extractor response parsing) | Claude's call |
| Screenshot storage | S3-compatible object storage; SeaweedFS in local dev (S3 on 8333) | Claude's call |
| Tests | Vitest; integration tests against a real Postgres | Claude's call |
| Local dev | Docker Compose: api, worker, migrate, postgres, seaweedfs, extractor | |

## Architecture

```
client ──HTTP──▶ API (Fastify) ──▶ Postgres (uploads, recipes, pg-boss jobs)
                    │    └────────▶ Object storage (screenshots)
                    └─ enqueues job
Worker (same codebase, separate process) ──▶ pulls job ──▶ reads screenshots from storage
                                           ──▶ POST /extract on Recipe Extractor
                                           ──▶ writes recipes + upload status in one transaction
```

The API and worker are the same package with two entry points (`src/server.ts`,
`src/worker.ts`) so they deploy and scale independently but share code.

## Data model

Terms follow the extractor's `CONTEXT.md` (Screenshot, Extraction, Recipe, Ingredient Group,
Ingredient, Original Text, Step, Warning). The recipe book adds **Upload**: one user
submission of 1–5 Screenshots, and the record of its Extraction.

### `users`
| column | type | notes |
|---|---|---|
| id | uuid pk | Our id; the only user id the rest of the schema references |
| email | text null, unique | Unique (user decision), stored lowercased. Nullable because some sign-in methods have no email; Postgres allows many nulls under a unique constraint |
| display_name | text null | |
| created_at | timestamptz | |

### `user_identities`
| column | type | notes |
|---|---|---|
| user_id | uuid fk → users, cascade | |
| provider | text | e.g. `clerk`, later `better-auth` |
| provider_user_id | text | The provider's id for this user |

Primary key `(provider, provider_user_id)`; index on `user_id`. One user can have several
identities, which is what lets the Clerk → Better Auth migration keep `users.id` stable.

Both tables ship empty in the first build.

### `uploads`
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| owner_id | uuid null, fk → users | Null until auth is on; `on delete cascade`: deleting a user deletes their data (user decision) |
| status | enum `pending`, `processing`, `succeeded`, `no_recipe`, `failed` | |
| failure_code | text null | Extractor error code or `extractor_unreachable` |
| no_recipe_reason | text null | From extractor 422 `no_recipe_found` |
| warnings | jsonb not null default `[]` | Extraction-level warnings |
| attempts | int not null default 0 | |
| created_at, updated_at | timestamptz | |

### `screenshots`
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| upload_id | uuid fk → uploads, cascade | |
| position | int | Page order, 0-based; sent to extractor in this order |
| storage_key | text | Object key in the bucket |
| content_type | text | |
| size_bytes | int | |

### `recipes`
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| upload_id | uuid fk → uploads, `set null` on delete | Provenance; recipe outlives its upload |
| owner_id | uuid null, fk → users | Null until auth is on; `on delete cascade`: deleting a user deletes their data (user decision) |
| private | boolean not null default false | Stored now, enforced later |
| title | text null | Extractor may return null; never invented |
| description | text null | |
| servings | text null | As written, e.g. "12 cookies" |
| prep_minutes, cook_minutes, total_minutes | int null | |
| source | text null | |
| ingredient_groups | jsonb not null | Extractor `IngredientGroup[]` shape exactly |
| steps | jsonb not null | `string[]` |
| notes | jsonb not null | `string[]` |
| warnings | jsonb not null | Recipe-level warnings from extraction |
| edited | boolean not null default false | True once a user has edited it |
| search | tsvector, generated, stored | See below |
| created_at, updated_at | timestamptz | |

Indexes: GIN on `search`; btree on `(created_at desc, id)` for pagination.

### Search column

Generated from title and ingredient names, using both the `english` config (stemming:
"tomato" matches "tomatoes") and `simple` config (language-neutral, so non-English names
still match exactly):

```sql
search tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('simple',  coalesce(title, '')), 'A') ||
  setweight(to_tsvector('english', jsonb_path_query_array(ingredient_groups, '$[*].ingredients[*].name')), 'B') ||
  setweight(to_tsvector('simple',  jsonb_path_query_array(ingredient_groups, '$[*].ingredients[*].name')), 'B')
) STORED
```

Queries use `websearch_to_tsquery` (both configs, OR'd), ranked by `ts_rank`. Drizzle
does not model generated tsvector columns well; this column and its index are written as
a raw SQL migration.

## API

JSON over HTTP, prefix `/v1`. Errors use one shape: `{ "error": { "code": string, "message": string, "details"?: object } }`.

| Method & path | Purpose |
|---|---|
| `POST /v1/uploads` | Multipart, field `files`, 1–5 images. Validates count/type/size with the same limits as the extractor, stores screenshots, creates upload (`pending`), enqueues job. Returns `202` with the upload. |
| `GET /v1/uploads` | List uploads, newest first, paginated. For a "processing / failed" tray in the app. |
| `GET /v1/uploads/:id` | Upload with status, failure info, warnings, screenshot URLs, and the ids of recipes it produced. Clients poll this. |
| `POST /v1/uploads/:id/retry` | Allowed from `failed` or `no_recipe` (the vision model can miss). Resets to `pending`, re-enqueues. `409` otherwise. (Claude's call) |
| `GET /v1/recipes?q=&cursor=&limit=` | List recipes (summary fields: id, title, times, servings, source, first screenshot thumbnail URL, created_at). `q` searches title + ingredients. Cursor pagination on `(created_at, id)`; when `q` is set, order by rank then `(created_at, id)`. Default limit 20, max 100. |
| `GET /v1/recipes/:id` | Full recipe plus its source screenshot URLs. |
| `PUT /v1/recipes/:id` | Replace the editable fields: title, description, servings, prep/cook/total minutes, source, ingredient_groups, steps, notes, private. Body schema is derived from the extractor's Recipe (same Ingredient shape and unit list) minus `warnings`, plus `private`. Sets `edited = true`. |
| `DELETE /v1/recipes/:id` | Delete recipe. Upload and screenshots remain. |
| `GET /health` | Liveness, checks DB. |

Screenshot URLs are presigned GET URLs with a short expiry, generated on read.

## Extraction flow

1. `POST /v1/uploads`: validate, write screenshots to storage, insert `uploads` + `screenshots`
   rows, enqueue job `extract-upload {uploadId}` — upload rows and job enqueue in one DB
   transaction (pg-boss supports sending within a caller's transaction) so there is never an
   upload without a job.
2. Worker picks up job: sets `processing`, increments `attempts`, loads screenshots in
   `position` order, calls `POST {EXTRACTOR_URL}/extract`.
3. Outcome handling:
   - **200**: parse with Zod. In one transaction insert one `recipes` row per extracted
     recipe and set upload `succeeded` with extraction-level warnings.
   - **422 `no_recipe_found`**: set `no_recipe` with reason. Terminal, no retry.
   - **502 `extraction_failed`, network error, timeout, 5xx**: transient. Let pg-boss retry
     (3 attempts, exponential backoff). After final attempt, set `failed` with code.
   - **413 / 415 / 422 count**: should be impossible since we validate first; treat as
     `failed`, no retry, and log loudly.
   - **200 but response fails Zod parsing**: `failed`, code `invalid_extractor_response`, no retry.
   - Error bodies are parsed tolerantly: FastAPI's own validation 422s return `detail` as an
     array, not `{code}`. Anything unrecognised maps to `failed` with code `extractor_error_<status>`.
4. Idempotency: the worker writes recipes only if the upload is not already `succeeded`
   (checked inside the transaction with a row lock), so a duplicated job cannot create
   duplicate recipes.

5. Retry policy: pg-boss `retryLimit: 2` (3 attempts total), `retryBackoff: true`.
6. Stuck-upload guard: if a worker crashes or pg-boss expires a job on its final attempt, no
   handler runs. A periodic sweeper (pg-boss scheduled job, every 5 min) marks uploads that
   have been `processing` or `pending` longer than 15 minutes with no active job as `failed`,
   code `stalled`. Upholds the "never silently drop an upload" anti-goal.

Extractor call timeout: 120 s (vision calls on 5 images can be slow).

Upload limits (`MAX_SCREENSHOTS`, `MAX_SCREENSHOT_BYTES`, allowed types) are config values
defaulting to the extractor's (5, 10 MB, png/jpeg/webp), not hardcoded.

## Prepared for accounts

Auth provider: **Clerk** to start, keeping the option to migrate to **Better Auth** later.
The design keeps Clerk at the edge so that migration touches one plugin, not the app.

### Ships in the first build

- The `users` and `user_identities` tables (see Data model), created in the initial migrations.
- `recipes.owner_id` and `uploads.owner_id` are foreign keys to **our** `users.id`, never
  Clerk's user id. Both stay nullable until auth is turned on.

Nothing else from this section ships yet. Login checks and visibility rules are **not
enforced** in the first build; the API stays open (local / private network only, per Non-goals).

### When auth is turned on

- **One Fastify auth plugin** reads `Authorization: Bearer <token>`, verifies it through a
  provider interface, finds or creates the user, and sets `request.user.id` (our uuid):

  ```ts
  interface AuthProvider {
    verify(token: string): Promise<{ provider: string; providerUserId: string; email: string | null }>;
  }
  ```

  Find-or-create looks up `user_identities` by `(provider, provider_user_id)`; on a miss it
  inserts a `users` row and its identity in one transaction. If the email already belongs to
  another user, it does **not** silently link the new identity (that would let anyone who
  controls an unverified email take over an account); it returns `409 email_in_use`. Linking
  identities to an existing user happens only through the deliberate migration import below.
  (Claude's call)
- **Deleting a user** deletes their uploads and recipes via `on delete cascade`, and their
  screenshots must be removed from object storage by the same delete operation (storage is
  not covered by the database cascade).
- **Routes never import the Clerk SDK.** Only the Clerk implementation of `AuthProvider` does.
- **No app data in Clerk.** Nothing is stored in Clerk user metadata; no Clerk Organizations.
  Everything the app knows about a user lives in our database.
- Populate `owner_id` on create. Filter lists with `WHERE NOT private OR owner_id = :me`.
  Restrict edit, delete and retry to the owner.
- **Client:** whichever client is built wraps auth in its own small module
  (`useCurrentUser`, `getToken`, `signOut`) so screens never call Clerk directly. Guidance for
  the client project; nothing to build in this repo.

### Migration path to Better Auth

1. Add Better Auth with its Drizzle adapter, pointing at our database.
2. Import users from Clerk, linking each to the existing `users` row via a new
   `user_identities` row (`provider = 'better-auth'`). Our `users.id` never changes, so
   `owner_id` foreign keys need no rewrite.
3. During cutover, the auth plugin accepts both token types (a second `AuthProvider`,
   chosen by token format/issuer).
4. Remove the Clerk provider and SDK.

## Configuration

`DATABASE_URL`, `EXTRACTOR_URL`, `S3_ENDPOINT` (used by the server to talk to storage),
`S3_PUBLIC_ENDPOINT` (host used when signing URLs for clients; differs from `S3_ENDPOINT`
in Compose, where SeaweedFS is `seaweedfs:8333` internally but `localhost:8333` to clients), `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
`S3_SECRET_ACCESS_KEY`, `S3_REGION`, `PORT`, `MAX_SCREENSHOTS`, `MAX_SCREENSHOT_BYTES`. Validated at startup with Zod; process exits on
missing config.

## Testing

- Unit: extractor response parsing and outcome mapping; search query building; request validation.
- Integration (real Postgres via Compose/testcontainers): upload → job → recipes with the
  extractor stubbed by a local fake HTTP server; search by ingredient (including plural and
  non-English names); stalled-upload sweeper; extractor error bodies of unexpected shape; edit updates search results; retry from failed; duplicate job does not
  duplicate recipes.
- No tests hit OpenAI; the extractor has its own live tests.

## Left to the builder

- Project layout inside `src/`, naming, logging setup (Fastify's pino default is fine).
- Exact pagination cursor encoding.
- Docker image details and Compose wiring (the extractor runs from its own repo's image).
- Presigned URL expiry (suggest 15 minutes).
