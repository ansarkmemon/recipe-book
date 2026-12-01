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

## Use it on your phone

The web app (`web/`) is a PWA. The phone reaches it over [Tailscale](https://tailscale.com), so the API
never touches the public internet.

1. Install Tailscale on the Mac and on the iPhone (App Store) and sign in to the same account on both.
   In the Tailscale admin console, enable MagicDNS and HTTPS certificates.
2. Find the Mac's name: `tailscale status` (first line), e.g. `my-mac.tailnet-name.ts.net`.
3. In `.env`, point screenshot links at Tailscale:
   `S3_PUBLIC_ENDPOINT=https://my-mac.tailnet-name.ts.net:8443`
4. Start everything: `docker compose up --build -d` (the `web` service serves the app on `127.0.0.1:8080`
   and proxies `/v1` to the API).
5. Publish it on the tailnet:
   ```sh
   tailscale serve --bg --https=443 http://localhost:8080    # app + API
   tailscale serve --bg --https=8443 http://localhost:8333   # screenshot images (SeaweedFS)
   ```
6. On the iPhone, open `https://my-mac.tailnet-name.ts.net` in Safari, then Share → Add to Home Screen.

`tailscale serve status` shows what is published; `tailscale serve reset` removes it. Saving a recipe only
works while the Mac is awake with Docker running and Tailscale on.

### Phone testing during development

Run the API and worker as in "Dev mode", `npm run dev` in `web/`, and publish the Vite dev server instead
of nginx: `tailscale serve --bg --https=443 http://127.0.0.1:5173`. The dev server listens on loopback only. Vite proxies `/v1` to `localhost:3000`.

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
