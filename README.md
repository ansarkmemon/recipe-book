# Recipe Book Backend

TypeScript API (Fastify 5, Drizzle, pg-boss) that accepts recipe screenshots, extracts them in the
background via the sibling Recipe Extractor service, and serves a searchable, editable recipe collection
from Postgres. Design: `docs/superpowers/specs/2026-11-28-recipe-book-backend-design.md`.

## Prerequisites

- Docker (with Compose)
- Node 22
- The sibling extractor repo checked out at `../recipe-extractor-new`, with its `.env` containing the OpenAI key

## Run everything in Docker

```sh
cp .env.example .env
docker compose up --build
```

This starts postgres, seaweedfs (local S3), the extractor, a one-shot `migrate`, the `api` (http://localhost:3000)
and the `worker`. Stop any local server already on port 3000 first. The extractor is not published to the host.

## Dev mode

```sh
docker compose up -d postgres seaweedfs
npm install
npm run db:migrate
npm run dev      # API
npm run worker   # worker, in a second terminal
```

Run the extractor separately so it listens on `localhost:8000`.

## Tests

```sh
docker compose up -d postgres seaweedfs && npm test
npm run typecheck
```

## API

JSON over HTTP, prefix `/v1`. Errors: `{ "error": { "code", "message", "details"? } }`.

| Method & path | Purpose |
|---|---|
| `POST /v1/uploads` | Multipart, field `files`, 1-5 images (png/jpeg/webp, max 10 MB each). Stores screenshots, creates a `pending` upload, enqueues extraction. Returns `202`. |
| `GET /v1/uploads` | List uploads, newest first, paginated. |
| `GET /v1/uploads/:id` | Upload status, failure info, warnings, screenshot URLs, produced recipe ids. Clients poll this. |
| `POST /v1/uploads/:id/retry` | Re-run extraction from `failed` or `no_recipe` and returns `202`; `409` otherwise. |
| `GET /v1/recipes?q=&cursor=&limit=` | List recipes (summary fields + thumbnail URL). `q` searches title and ingredients. Default limit 20, max 100. |
| `GET /v1/recipes/:id` | Full recipe plus source screenshot URLs. |
| `PUT /v1/recipes/:id` | Replace the editable fields; sets `edited = true`. |
| `DELETE /v1/recipes/:id` | Delete a recipe (upload and screenshots remain). |
| `GET /health` | Liveness, checks the DB. |

Screenshot URLs are presigned GET URLs with a short expiry.

## Notes

- There is no authentication yet. Do not expose the API publicly until auth exists.
- Compose overrides the `.env.example` hostnames in-container (`postgres`, `seaweedfs`, `extractor`).
