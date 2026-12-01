# Recipe Book Web App (PWA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A phone-first React PWA, installed on the user's iPhone over Tailscale, for uploading recipe screenshots, browsing/searching/editing recipes, and following a recipe while cooking.

**Architecture:** A Vite + React app in `web/` talking to the existing `/v1` API with no backend behaviour change. Non-UI layers (`api/`, `queries/`, `cooking/`, `format/`) have no DOM dependency so they port to React Native. In Docker, nginx serves the build and proxies `/v1` to `api`; `tailscale serve` puts it on one HTTPS origin.

**Tech Stack:** React 19, TypeScript (strict), Vite, `vite-plugin-pwa`, TanStack Query v5, React Router v7 (`react-router`), Tailwind CSS v4, zod 4 (backend schemas), `@dnd-kit/core` + `@dnd-kit/sortable`, Vitest + React Testing Library + jsdom, nginx, Tailscale. Package manager: npm.

**Spec:** `docs/superpowers/specs/2026-12-01-recipe-book-web-design.md` — read it, and the mockups at `docs/design/recipe-book-mobile-app.pdf`, before starting any task.

## Global Constraints

- No backend behaviour change. The only backend edit is Task 1's type-only move.
- Build against the API exactly as in README "API". Request bodies are snake_case; responses camelCase.
- Errors: `{ "error": { "code", "message", "details"? } }`; show `message`.
- iOS 18.4+ Safari, home-screen standalone. HTTPS required. Respect safe areas (`viewport-fit=cover`, `env(safe-area-inset-*)`). Tap targets ≥44 pt.
- Light and dark via `prefers-color-scheme`, colours as Tailwind theme tokens matching the mockups.
- Dropped from mockups (do not build): filter chips, filter icon, All/Titles/Ingredients toggle, recipe count, ingredient snippet in search rows, upload Dismiss, per-step "cut off" badges, cover crop, in-app photo grid.
- Uploads: 1–5 files, `image/png|image/jpeg|image/webp`, ≤10 485 760 bytes each, multipart field `files`, in page order.
- Upload polling: every 3000 ms while any upload is `pending`/`processing`; otherwise not.
- Search debounce 300 ms; recent searches: last 5, on device.
- Recipe list page size 20.
- Cooking progress: per recipe on device, expires after 24 h (86 400 000 ms), reset when the recipe's steps change.
- Unreachable API copy, verbatim: `Can't reach your recipe book. Is Tailscale on?`
- Missing title copy, verbatim: `Untitled recipe` (italic).
- Process: after each task, the user tests it on the iPhone (or browser for Tasks 1–2). **Commit only after the user confirms.** Then the next task.

## Review Focus

1. **Sparse recipes** (`title: null`, ingredient `name: ""`, no steps, no times, no screenshots, `servings: null`) → every screen renders; "Untitled recipe", `original_text` fallback, missing stats omitted, placeholder image. Pinned in Tasks 5 and 9.
2. **Presigned image expired** (app left open >15 min, or resumed from background) → image refetches its query once and shows the placeholder if that also fails; never a refetch loop. Pinned in Task 4.
3. **Recipe edited while cooking progress exists** (steps shortened or reworded) → progress resets instead of pointing at a missing step. Pinned in Task 10.
4. **Double-tap "Extract recipe" or flaky network mid-upload** → one request in flight at a time; on failure the selection stays with Retry; on success it clears. Pinned in Task 7.
5. **App backgrounded and resumed while cooking** → wake lock re-acquired on `visibilitychange`; released on leaving the recipe. Pinned in Task 10.

---

## File Structure

```
src/api-types.ts                     (Task 1) dependency-free response types
web/
  package.json, tsconfig.json, vite.config.ts, index.html, Dockerfile, nginx.conf
  public/                            icons (placeholder), apple-touch-icon
  src/
    main.tsx, App.tsx, routes.tsx, index.css
    api/client.ts, api/endpoints.ts, api/types.ts
    queries/keys.ts, queries/recipes.ts, queries/uploads.ts
    format/quantity.ts, format/time.ts, format/failure.ts
    cooking/store.ts, cooking/useCookingProgress.ts, cooking/useWakeLock.ts
    edit/form.ts
    components/  TabBar, RemoteImage, ErrorState, Skeleton, Toast, ConfirmDialog, SwipeRow, ScreenshotViewer
    screens/     RecipesScreen, SearchView, AddScreen, UploadsScreen, RecipeScreen, EditScreen
  test/          *.test.ts(x), setup.ts
```

---

### Task 1: Dependency-free API types

**Files:**
- Create: `src/api-types.ts`
- Modify: `src/recipes/repository.ts` (move `RecipeSummary`, `RecipeDetail`; re-export), `src/uploads/service.ts` (move `UploadView`; re-export)
- Test: existing suite

**Interfaces:**
- Produces (`src/api-types.ts`, imports only `type` from `./extractor/schemas.js`): `RecipeSummary`, `RecipeDetail`, `UploadStatus = 'pending'|'processing'|'succeeded'|'no_recipe'|'failed'`, `UploadView` (with `status: UploadStatus`), `Screenshot = { id: string; position: number; url: string }`, `Page<T> = { items: T[]; nextCursor: string | null }`, `ApiErrorBody = { error: { code: string; message: string; details?: unknown } }`.

- [ ] **Step 1:** Move the interfaces verbatim into `src/api-types.ts`; in the old files `export type { … } from '../api-types.js'`. `UploadView.status` uses `UploadStatus` instead of `UploadRow['status']`.
- [ ] **Step 2:** Run `npm run typecheck && npm test`. Expected: both pass, no test changes.
- [ ] **Step 3:** Verify `grep -E "^import" src/api-types.ts` shows only `import type … from './extractor/schemas.js'`.
- [ ] **Step 4:** User confirms → commit `refactor: move API response types into dependency-free module`.

---

### Task 2: Web scaffold, app shell and PWA manifest

**Files:**
- Create: `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/{main,App,routes}.tsx`, `web/src/index.css`, `web/src/components/TabBar.tsx`, `web/public/` icons, `web/test/setup.ts`, `web/test/App.test.tsx`
- Modify: `vitest.config.ts` (root: `exclude: ['web/**', 'node_modules/**']`), `.gitignore` (`web/dist`, `web/dev-dist`)

**Interfaces:**
- Produces: routes `/` (Recipes), `/add`, `/uploads`, `/recipes/:id`, `/recipes/:id/edit`; `<TabBar uploadsBadge: boolean />`; a `QueryClient` in `main.tsx` (`retry: 1`, `staleTime: 30_000`); placeholder screens later tasks replace.
- Import alias: `@shared/*` → `../src/*` (vite `resolve.alias` + tsconfig `paths`). `resolve.dedupe: ['zod']` and tsconfig `paths: { "zod": ["./node_modules/zod"] }` so shared files resolve `zod` from `web/node_modules` (the Docker build has no root `node_modules`).

- [ ] **Step 1: Write failing tests** (`web/test/App.test.tsx`, render `App` in `MemoryRouter`):
```tsx
test('shows Recipes, Add and Uploads tabs', () => { /* getByRole('link',{name:'Recipes'|'Add'|'Uploads'}) */ });
test('active tab follows the route', () => { /* at '/uploads', Uploads link has aria-current="page" */ });
test('hides the tab bar on /recipes/:id/edit', () => {});
test('uploads badge renders when uploadsBadge is true', () => {});
```
- [ ] **Step 2:** `cd web && npm test`. Expected: FAIL (App missing).
- [ ] **Step 3:** Scaffold with Vite React-TS template; add deps from Tech Stack. Vite `server.proxy['/v1'] = 'http://localhost:3000'`, `server.allowedHosts: ['.ts.net']`, `server.host: true`. `vite-plugin-pwa`: `registerType: 'autoUpdate'`, manifest `name: 'Recipe Book'`, `short_name: 'Recipes'`, `display: 'standalone'`, `start_url: '/'`, theme/background colours from the light mockup, 192/512 icons; workbox `navigateFallbackDenylist: [/^\/v1\//]`, no runtime caching. `index.html`: `viewport-fit=cover`, `apple-mobile-web-app-capable`, `apple-touch-icon` 180 px, `apple-mobile-web-app-status-bar-style: default`.
- [ ] **Step 4:** Tailwind theme tokens for light/dark (warm off-white background, burnt-orange accent, muted text) from the mockups. Build `TabBar` and the shell per mockup p.1 bottom bar.
- [ ] **Step 5:** `cd web && npm test && npx tsc --noEmit && npm run build`. Expected: pass; `web/dist/manifest.webmanifest` exists. Root `npm test` still passes and runs no `web/` tests.
- [ ] **Step 6:** User checks `npm run dev` in a desktop browser (phone-sized viewport, light and dark). Confirms → commit `feat(web): scaffold PWA shell with tab navigation`.

---

### Task 3: Phone access over Tailscale

**Files:**
- Create: `web/Dockerfile`, `web/nginx.conf`
- Modify: `docker-compose.yml` (add `web`; `S3_PUBLIC_ENDPOINT: ${S3_PUBLIC_ENDPOINT:-http://localhost:8333}`), `.env.example` (comment for the Tailscale value), `README.md` ("Use it on your phone")

**Interfaces:**
- Produces: `web` service on `127.0.0.1:8080`; documented dev loop for later tasks' phone tests.

- [ ] **Step 1:** `web/Dockerfile`: build context repo root; stage 1 `node:22-slim` copies `web/` and `src/` (shared files only need `src/api-types.ts`, `src/extractor/schemas.ts`, `src/recipes/schemas.ts`), `npm ci && npm run build` in `web/`; stage 2 `nginx:1.27-alpine` with `web/dist` → `/usr/share/nginx/html`.
- [ ] **Step 2:** `web/nginx.conf`: `client_max_body_size 55m`; `location /v1/ { proxy_pass http://api:3000; proxy_read_timeout 120s; }`; `location / { try_files $uri /index.html; }`; `Cache-Control: no-cache` for `/index.html`, `/sw.js`, `/manifest.webmanifest`; long cache for `/assets/`.
- [ ] **Step 3:** Compose `web` service: `build: { context: ., dockerfile: web/Dockerfile }`, `ports: ["127.0.0.1:8080:80"]`, `depends_on: api`.
- [ ] **Step 4:** Run `docker compose up --build -d` then `curl -sf localhost:8080/ | grep -q '<div id="root">' && curl -sf localhost:8080/v1/recipes`. Expected: both succeed.
- [ ] **Step 5: Verify presigned images through Tailscale (spec risk).** With Tailscale on the Mac: `tailscale serve --bg --https=443 http://localhost:8080` and `tailscale serve --bg --https=8443 http://localhost:8333`; set `S3_PUBLIC_ENDPOINT=https://<machine>.<tailnet>.ts.net:8443` in `.env`; `docker compose up -d api worker`. Upload one screenshot via curl, then `curl -sf -o /dev/null -w '%{http_code}' "<screenshot url from GET /v1/uploads/:id>"`. Expected: `200`. If `403 SignatureDoesNotMatch`: add an nginx `server { listen 8443; location / { proxy_pass http://seaweedfs:8333; proxy_set_header Host $http_host; } }` exposed on `127.0.0.1:8443`, re-point the `:8443` serve at it (Tailscale on 8444 if the port clashes), re-test, and record which variant worked in the README.
- [ ] **Step 6:** README "Use it on your phone": install Tailscale on Mac and iPhone (same account), the two `tailscale serve` commands, the `.env` line, `docker compose up --build`, open `https://<machine>.<tailnet>.ts.net` in Safari → Share → Add to Home Screen. Dev loop: `tailscale serve --bg --https=443 http://localhost:5173` while `npm run dev` runs in `web/`; `tailscale serve reset` to undo.
- [ ] **Step 7:** User installs the app on the iPhone and sees the shell full-screen with its icon. Confirms → commit `feat(web): nginx container and Tailscale phone access`.

---

### Task 4: API client, query hooks, remote images

**Files:**
- Create: `web/src/api/{client,endpoints,types}.ts`, `web/src/queries/{keys,recipes,uploads}.ts`, `web/src/components/{RemoteImage,ErrorState}.tsx`
- Test: `web/test/api.test.ts`, `web/test/queries.test.tsx`, `web/test/RemoteImage.test.tsx`

**Interfaces:**
- `api/types.ts` re-exports `@shared/api-types` and `RecipeUpdate`, `RecipeUpdateSchema` from `@shared/recipes/schemas`, `unitSchema`, `IngredientGroup`, `Ingredient` (=`z.infer<typeof ingredientSchema>`), `Unit` (=`z.infer<typeof unitSchema>`) from `@shared/extractor/schemas`.
- `client.ts`: `class ApiError extends Error { status: number; code: string; details?: unknown }`; `class NetworkError extends Error {}`; `request<T>(path: string, init?: RequestInit): Promise<T>` — `fetch` rejection → `NetworkError`; non-2xx → `ApiError` from envelope (fallback `code: 'http_<status>'`, `message: 'Something went wrong (<status>)'`); `204` → `undefined`.
- `endpoints.ts`: `listRecipes({ q?, cursor?, limit? }): Promise<Page<RecipeSummary>>`, `getRecipe(id): Promise<RecipeDetail>`, `updateRecipe(id, body: RecipeUpdate): Promise<RecipeDetail>`, `deleteRecipe(id): Promise<void>`, `createUpload(files: File[]): Promise<UploadView>`, `listUploads({ cursor?, limit? }): Promise<Page<UploadView>>`, `getUpload(id): Promise<UploadView>`, `retryUpload(id): Promise<UploadView>`. Query strings via `URLSearchParams`; whitespace-only `q` omitted.
- `keys.ts`: `recipeKeys.list(q: string)` = `['recipes', 'list', q]`, `recipeKeys.detail(id)` = `['recipes', 'detail', id]`, `uploadKeys.list()` = `['uploads', 'list']`.
- `queries/recipes.ts`: `useRecipeList(q: string)` (infinite, limit 20), `useRecipe(id)`, `useUpdateRecipe()` (on success set detail cache, invalidate `['recipes','list']`), `useDeleteRecipe()` (remove detail, invalidate lists).
- `queries/uploads.ts`: `useUploads()` (infinite; `refetchInterval` 3000 while any loaded item is `pending|processing`, else `false`; when an id moves from active to inactive between fetches, invalidate `['recipes','list']`), `useHasActiveUploads(): boolean` (derived from the same query, drives the tab badge and the Recipes "Extracting N" row), `useCreateUpload()` (invalidates uploads), `useRetryUpload()`.
- `isUnreachable(err: unknown): boolean` — `NetworkError`, or `ApiError` with status 502/503/504.
- `<RemoteImage src: string | null; alt: string; className?: string; onExpired?: () => void />` — on first `error` for a given `src` calls `onExpired` once; on a second error (or null `src`) renders the placeholder (plate illustration from mockups).
- `<ErrorState error: unknown; onRetry: () => void />` — unreachable copy from Global Constraints when `isUnreachable`, otherwise the error message.

- [ ] **Step 1: Write failing tests** (mock `fetch` with `vi.stubGlobal`):
```ts
test('listRecipes encodes q and omits whitespace-only q', async () => { /* 'chicken & rice' → ?q=chicken+%26+rice&limit=20; '  ' → no q */ });
test('non-2xx throws ApiError with envelope code and message', async () => { /* 409 {error:{code:'not_retryable',message:'x'}} */ });
test('non-JSON error body falls back to http_<status>', async () => {});
test('fetch rejection throws NetworkError', async () => {});
test('deleteRecipe resolves undefined on 204', async () => {});
test('createUpload sends files in order under field "files"', async () => { /* inspect FormData.getAll('files') names */ });
test('useUploads polls every 3s while an upload is processing and stops after', async () => { /* fake timers */ });
test('useUploads invalidates recipe lists when an upload finishes', async () => {});
test('RemoteImage calls onExpired once, then shows placeholder', () => { /* fire error twice on same src */ });
test('RemoteImage retries afresh when src changes', () => {});
test('ErrorState shows the Tailscale message for NetworkError', () => {});
```
- [ ] **Step 2:** `cd web && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement per Interfaces.
- [ ] **Step 4:** `cd web && npm test && npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** User confirms (no UI yet; reviews the diff) → commit `feat(web): typed API client and query hooks`.

---

### Task 5: Recipes screen

**Files:**
- Create: `web/src/screens/RecipesScreen.tsx`, `web/src/format/time.ts`, `web/src/components/Skeleton.tsx`
- Modify: `web/src/App.tsx` (badge from `useHasActiveUploads`)
- Test: `web/test/RecipesScreen.test.tsx`, `web/test/format.test.ts`

**Interfaces:**
- Consumes: `useRecipeList`, `useHasActiveUploads`, `useUploads`, `RemoteImage`, `ErrorState`.
- Produces: `formatMinutes(min: number | null): string | null` (`35` → `"35 min"`, `90` → `"1 h 30 min"`, `60` → `"1 h"`, `null` → `null`); `recipeTitle(title: string | null): { text: string; untitled: boolean }`; `<RecipeCard recipe: RecipeSummary variant: 'hero' | 'tile' | 'row' />` (row variant used by Task 6).

- [ ] **Step 1: Write failing tests:**
```ts
test('formatMinutes', () => { /* 35, 60, 90, 0 → "0 min", null */ });
test('first recipe renders as hero, rest as two-column tiles', () => {});
test('null title renders "Untitled recipe" in italics; null times and servings are omitted', () => {});
test('null thumbnailUrl renders the placeholder', () => {});
test('shows "Extracting 2 uploads…" row linking to /uploads when uploads are active', () => {});
test('loads the next page when the sentinel scrolls into view', () => { /* mock IntersectionObserver */ });
test('empty collection shows "Add a recipe" linking to /add', () => {});
test('network error shows the Tailscale message with Retry', () => {});
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement per mockup p.1 minus dropped items: large title, search field (tapping it enters search mode — a stub until Task 6), in-flight row, "Recently added" hero + grid, floating "+" to `/add`, `IntersectionObserver` sentinel for `fetchNextPage`, skeletons while loading. A `RemoteImage`'s `onExpired` refetches the list.
- [ ] **Step 4:** Run tests and `tsc`; expect PASS.
- [ ] **Step 5:** User tests on iPhone with real recipes (dev loop from Task 3). Confirms → commit `feat(web): recipes list screen`.

---

### Task 6: Search

**Files:**
- Create: `web/src/screens/SearchView.tsx`, `web/src/search/recent.ts`, `web/src/search/highlight.ts`, `web/src/components/{SwipeRow,ConfirmDialog}.tsx`
- Modify: `web/src/screens/RecipesScreen.tsx` (search mode via `?q=` search param)
- Test: `web/test/search.test.tsx`

**Interfaces:**
- Produces: `loadRecent(storage: Storage): string[]`, `pushRecent(storage: Storage, q: string): string[]` (trimmed, case-insensitive dedupe, newest first, max 5; storage errors swallowed); `highlightParts(text: string, q: string): { text: string; match: boolean }[]` (case-insensitive, whole query split on whitespace, regex-escaped); `useDebouncedValue<T>(value: T, ms: number): T`; `<SwipeRow actions: { label: string; icon: ReactNode; tone: 'neutral' | 'danger'; onPress: () => void }[]>`; `<ConfirmDialog title, body, confirmLabel, tone, onConfirm, onCancel />`.

- [ ] **Step 1: Write failing tests:**
```ts
test('pushRecent dedupes case-insensitively, keeps 5 newest', () => {});
test('loadRecent returns [] when storage throws', () => {});
test('highlightParts marks each query word, escapes regex chars', () => { /* 'chicken garlic', '(' */ });
test('typing debounces 300ms before querying', () => { /* fake timers: one listRecipes call with final text */ });
test('a submitted search is added to recent searches', () => {});
test('no results shows the "No recipes match" state with recent searches; tapping one searches it', () => {});
test('Cancel clears q and returns to the list', () => {});
test('swipe Delete asks to confirm, then deletes and removes the row', () => {});
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement per mockups pp.2–3 minus dropped items. Rows use `RecipeCard variant="row"` with highlighted title. Swipe Edit → `/recipes/:id/edit`. Record a recent search when results load for a non-empty debounced query, or when a recent item is tapped.
- [ ] **Step 4:** Run tests and `tsc`; expect PASS.
- [ ] **Step 5:** User tests on iPhone (swipe feel included). Confirms → commit `feat(web): search with recent searches and swipe actions`.

---

### Task 7: Add (upload) screen

**Files:**
- Create: `web/src/screens/AddScreen.tsx`, `web/src/upload/selection.ts`, `web/src/components/Toast.tsx`
- Test: `web/test/AddScreen.test.tsx`, `web/test/selection.test.ts`

**Interfaces:**
- Produces: `type Selected = { id: string; file: File; previewUrl: string }`; `addFiles(current: Selected[], incoming: File[]): { selected: Selected[]; errors: string[] }` — rejects non png/jpeg/webp (`"<name> isn't a PNG, JPEG or WebP image"`), >10 485 760 bytes (`"<name> is larger than 10 MB"`), and overflow past 5 (`"You can add up to 5 screenshots"`); `move(list, from, to)`; `remove(list, id)` (revokes the object URL). `useToast()` / `<ToastHost />`.

- [ ] **Step 1: Write failing tests:**
```ts
test('addFiles rejects wrong type, oversize, and a 6th file with the exact messages', () => {});
test('move reorders and page numbers follow', () => {});
test('Extract is disabled with 0 files and while a request is in flight', () => { /* double click → one createUpload */ });
test('success clears the selection, shows the toast and navigates to /', () => {});
test('failure keeps the selection, shows the error and a Retry that resends the same files in order', () => {});
test('network failure shows the Tailscale message', () => {});
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement per mockup p.4 with the spec's changes: "Choose screenshots" opens `<input type="file" accept="image/png,image/jpeg,image/webp" multiple>`; selected strip with page numbers, dnd-kit horizontal sortable (touch sensor, 150 ms press delay), × remove, "+ Add" tile while < 5; sticky "Extract recipe" with the mockup's helper text. Toast copy: `Extracting… you'll find it in Uploads`.
- [ ] **Step 4:** Run tests and `tsc`; expect PASS.
- [ ] **Step 5:** User uploads real screenshots from the iPhone, including one with Tailscale off to see the failure path. Confirms → commit `feat(web): add screenshots and start extraction`.

---

### Task 8: Uploads screen

**Files:**
- Create: `web/src/screens/UploadsScreen.tsx`, `web/src/format/failure.ts`, `web/src/format/relative.ts`
- Test: `web/test/UploadsScreen.test.tsx`, `web/test/format.test.ts` (extend)

**Interfaces:**
- Consumes: `useUploads`, `useRetryUpload`, `useRecipe` (for titles of `recipeIds`).
- Produces: `failureMessage(code: string | null): string` — `extractor_timeout` → `"Extraction took too long"`, `extractor_unreachable` → `"The extractor wasn't reachable"`, `stalled` → `"Extraction stopped unexpectedly"`, `invalid_extractor_response` → `"The extractor returned something unreadable"`, anything else → `"Extraction failed"`. `relativeTime(iso: string, now: number): string` (`"Just now"` < 1 min, `"4 min ago"`, `"1 h ago"`, `"Yesterday"`, then `"12 Nov"`).

- [ ] **Step 1: Write failing tests:**
```ts
test('failureMessage maps known codes and falls back', () => {});
test('relativeTime boundaries', () => {});
test('groups pending/processing under In progress, the rest under Recent', () => {});
test('succeeded shows "Done · 2 recipes" with each title linking to the recipe; null title shows Untitled recipe', () => {});
test('no_recipe shows noRecipeReason and Retry; failed shows mapped message and Retry; no Dismiss anywhere', () => {});
test('Retry calls retryUpload and the item moves to In progress', () => {});
test('loads more uploads on scroll', () => {});
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement per mockup p.5 minus Dismiss. In-progress rows show an indeterminate animated bar (`prefers-reduced-motion` → static). Stacked screenshot thumbnails use `RemoteImage` with `onExpired` → refetch.
- [ ] **Step 4:** Run tests and `tsc`; expect PASS.
- [ ] **Step 5:** User uploads on the phone, watches it move from In progress to Done, and sees the tab badge and the Recipes row appear and clear. Confirms → commit `feat(web): uploads screen with polling and retry`.

---

### Task 9: Recipe detail

**Files:**
- Create: `web/src/screens/RecipeScreen.tsx`, `web/src/format/quantity.ts`, `web/src/components/ScreenshotViewer.tsx`
- Test: `web/test/quantity.test.ts`, `web/test/RecipeScreen.test.tsx`

**Interfaces:**
- Consumes: `useRecipe`, `useDeleteRecipe`, `formatMinutes`, `recipeTitle`, `RemoteImage`, `ConfirmDialog`.
- Produces: `formatQuantity(q: number | null, max: number | null): string` — unicode fractions for ⅛ ¼ ⅓ ½ ⅔ ¾ (±0.01), mixed numbers (`1.5` → `"1½"`), otherwise up to 2 decimals trimmed; range with en dash (`2, 3` → `"2–3"`); `null` → `""`. `formatUnit(unit: Unit | null, q: number | null, max: number | null): string` — `fl_oz` → `"fl oz"`; plural when the larger amount > 1 for `clove, slice, piece, can, package, bunch, sprig, stick` (+s) and `pinch, dash` (+es); others unchanged. `ingredientName(i: Ingredient): string` — `name` if non-empty, else `original_text`.
- `<IngredientList groups onToggle? crossedOff? />` and `<StepList steps currentStep? onSelect? />` as separate components so Task 10 adds interaction without restructuring.

- [ ] **Step 1: Write failing tests:**
```ts
test('formatQuantity', () => { /* 0.5→½, 0.333→⅓, 1.5→1½, 2.25→2¼, 0.2→0.2, 2..3→2–3, null→"" */ });
test('formatUnit plurals and fl_oz', () => { /* clove 8→cloves, clove 1→clove, pinch 2→pinches, tbsp 4→tbsp */ });
test('renders groups with names, quantity column, muted preparation', () => {});
test('empty ingredient name falls back to original_text', () => {});
test('omits missing Prep/Cook/Total/Serves; hides Steps/Notes sections when empty', () => {});
test('warnings render as one banner whose link opens the screenshot viewer', () => {});
test('Edited badge only when edited', () => {});
test('Delete from the menu confirms, deletes, navigates to /', () => {});
test('404 shows "Recipe not found" with a link back to Recipes', () => {});
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement per mockup p.6 (and p.9 dark) with the spec's changes: one warnings banner, no per-step badge. Header image = first screenshot. `ScreenshotViewer`: full-screen, horizontal swipe (CSS scroll-snap), page indicator, close button. Footer dates as `"Added 12 Nov 2026 · Edited 14 Nov 2026"` (Edited part only when `edited`).
- [ ] **Step 4:** Run tests and `tsc`; expect PASS.
- [ ] **Step 5:** User opens several real recipes on the phone. Confirms → commit `feat(web): recipe detail screen`.

---

### Task 10: Cooking mode

**Files:**
- Create: `web/src/cooking/{store,useCookingProgress,useWakeLock}.ts`
- Modify: `web/src/screens/RecipeScreen.tsx`, `IngredientList`, `StepList`
- Test: `web/test/cooking.test.ts`, `web/test/useWakeLock.test.ts`, `web/test/RecipeScreen.test.tsx` (extend)

**Interfaces:**
- `store.ts`: `type CookingProgress = { stepsKey: string; currentStep: number | null; crossedOff: string[]; updatedAt: number }`; `interface ProgressStorage { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }`; `stepsKey(steps: string[]): string` (stable hash of the joined steps); `createCookingStore(storage: ProgressStorage, now: () => number)` → `{ load(recipeId: string, steps: string[]): CookingProgress; save(recipeId: string, p: CookingProgress): void; reset(recipeId: string): void }`. Storage key `cooking:<recipeId>`. `load` returns an empty progress when nothing stored, JSON invalid, older than 86 400 000 ms, `stepsKey` differs, or storage throws. Ingredient key `"<groupIndex>:<ingredientIndex>"`.
- `useCookingProgress(recipeId: string, steps: string[])` → `{ currentStep: number | null; select(i: number): void; next(): void; crossedOff: Set<string>; toggle(key: string): void; reset(): void; hasProgress: boolean }`. `next()` past the last step sets `currentStep` to `null`.
- `useWakeLock(active: boolean): void` — requests `navigator.wakeLock.request('screen')` when active and the document is visible; re-requests on `visibilitychange` → visible; releases on unmount / inactive; absent API or rejection is silent.

- [ ] **Step 1: Write failing tests:**
```ts
test('load returns empty progress when nothing stored', () => {});
test('save then load round-trips', () => {});
test('progress older than 24h is discarded', () => { /* now = saved + 86_400_001 */ });
test('changing the steps resets progress', () => {});
test('load survives corrupt JSON and a throwing storage', () => {});
test('next advances and clears after the last step', () => {});
test('useWakeLock requests on mount, re-requests after visibilitychange, releases on unmount', () => {});
test('useWakeLock is silent without navigator.wakeLock', () => {});
test('tapping a step highlights it, dims earlier ones, shows the sticky Next step button', () => {});
test('tapping an ingredient toggles its crossed-off state', () => {});
test('reopening the recipe restores the current step; Reset clears it', () => {});
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement. Recipe screen: `useWakeLock(true)` while mounted; a current step gets an accent background with earlier steps at reduced opacity; a sticky bottom "Next step" button (above the safe area) is shown when `currentStep !== null`; when restored progress exists, scroll the current step into view and show a small "Reset" action in the Steps header; crossed-off ingredients are struck through and muted. Larger type for steps and ingredients (spec: tap targets ≥44 pt).
- [ ] **Step 4:** Run tests and `tsc`; expect PASS.
- [ ] **Step 5:** User cooks (or simulates) with the phone: the screen stays on past the auto-lock time, place survives switching apps and reopening. Confirms → commit `feat(web): cooking mode with wake lock and step tracking`.

---

### Task 11: Edit recipe

**Files:**
- Create: `web/src/screens/EditScreen.tsx`, `web/src/edit/form.ts`, `web/src/edit/parseQuantity.ts`
- Test: `web/test/form.test.ts`, `web/test/EditScreen.test.tsx`

**Interfaces:**
- Consumes: `useRecipe`, `useUpdateRecipe`, `useDeleteRecipe`, `RecipeUpdateSchema`, `unitSchema`, `formatQuantity`, `ConfirmDialog`.
- Produces (`form.ts`): `type ListItem = { key: string; text: string }`; `type IngredientForm = { key: string; quantity: string; unit: Unit | ''; name: string; preparation: string; originalText: string | null }`; `type GroupForm = { key: string; name: string; ingredients: IngredientForm[] }`; `type RecipeForm = { title, description, servings, prepMinutes, cookMinutes, totalMinutes, source: string; groups: GroupForm[]; steps: ListItem[]; notes: ListItem[]; private: boolean }`; `recipeToForm(r: RecipeDetail): RecipeForm`; `formToUpdate(f: RecipeForm): { ok: true; body: RecipeUpdate } | { ok: false; errors: Record<string, string> }` — empty strings → `null`, minutes parsed as non-negative integers, blank steps/notes dropped, empty ingredients (no name and no quantity) dropped, result passed through `RecipeUpdateSchema.safeParse`. `original_text`: kept when the ingredient's quantity, unit, name and preparation are unchanged, otherwise rebuilt as `"<qty> <unit> <name>, <preparation>"` with missing parts and separators omitted.
- `parseQuantity(s: string): { quantity: number | null; max: number | null } | null` — accepts `""` (nulls), integers, decimals, `1/2`, `1 1/2`, unicode fractions and mixed (`1½`), ranges with `-` or `–`; `null` for unparseable input (form error `"Enter a number like 2, 1/2 or 2-3"`).

- [ ] **Step 1: Write failing tests:**
```ts
test('recipeToForm → formToUpdate round-trips an unedited recipe to an equal PUT body', () => {});
test('steps and notes are plain strings in the body (no objects)', () => {});
test('blank steps, notes and empty ingredients are dropped; empty strings become null', () => {});
test('invalid minutes or quantity returns field errors and no body', () => {});
test('original_text kept when unchanged, rebuilt when edited, built for new ingredients', () => {});
test('parseQuantity', () => { /* "2", "1.5", "1/2", "1 1/2", "1½", "2-3", "2–3", "", "abc"→null */ });
test('servings shows a stepper when numeric, a text field otherwise', () => {});
test('Save sends PUT and returns to the recipe; API error keeps the form and shows the message', () => {});
test('Cancel with unsaved changes asks to confirm', () => {});
```
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement per mockup p.7 minus the cover crop and with plain step text areas. Unit picker: native `<select>` with "Unit" (none) plus `unitSchema.options` (display via `formatUnit` with quantity 1). dnd-kit vertical sortable for ingredients within a group and for steps (drag handle only, so text areas stay editable). Private toggle, Delete recipe (confirm). Block in-app navigation with unsaved changes via React Router `useBlocker`.
- [ ] **Step 4:** Run tests and `tsc`; expect PASS.
- [ ] **Step 5:** User edits a real recipe on the phone (reorder steps, change a unit, add a group), saves, and checks that cooking progress reset when steps changed. Confirms → commit `feat(web): edit recipe screen`.

---

## Done when

- All tasks committed after user confirmation; `cd web && npm test && npx tsc --noEmit && npm run build` and root `npm test && npm run typecheck` pass.
- The app is installed on the iPhone over Tailscale and the user has captured, browsed, searched, cooked from and edited real recipes.
