# Recipe Cover Image (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user upload their own cover photo for a recipe from the Edit screen, and show that cover wherever a recipe picture appears.

**Architecture:**
- **Backend:** two nullable columns on `recipes`, objects in the existing screenshot bucket, and two new routes, `PUT` and `DELETE /v1/recipes/:id/cover`. `thumbnailUrl` follows the order cover, then first screenshot, then null.
- **Web:** the Edit screen holds a pending cover change next to the text form. On Save it sends the text update first, then the cover change, after shrinking the photo in the browser.

**Tech Stack:**
- **Backend:** Fastify 5, @fastify/multipart, Drizzle (Postgres 16), SeaweedFS (S3) and Vitest.
- **Web:** React 19, TanStack Query v5, React Router 8, Vitest with jsdom and React Testing Library.

**Spec:** [docs/superpowers/specs/2026-12-03-recipe-cover-image-design.md](../specs/2026-12-03-recipe-cover-image-design.md)

## Global Constraints

- Picture order everywhere: the cover, else the upload's position-0 screenshot, else null (the plate placeholder).
- Cover storage key: `covers/<recipeId>/<randomUUID>.<ext>`, with a new key on every set. Never reuse a key, because `RemoteImage` identifies images by URL path.
- `cover_storage_key` and `cover_source` are both null or both set, enforced by a DB check constraint.
- `cover_source` enum values: `uploaded` and `generated`. Phase 1 writes only `uploaded`.
- Old cover objects are deleted after the row update commits, best effort. A failure is logged with `request.log.warn` and never returned to the client.
- Upload limit: `config.maxScreenshotBytes` (10 MB). Types: PNG, JPEG and WebP, detected with `detectImageType`.
- Error codes:
  - `404 not_found`
  - `400 validation_error`
  - `413 cover_too_large`
  - `415 unsupported_image_type`
- Setting or removing a cover sets `edited = true` and bumps `updated_at`.
- Client shrink: the longest edge is at most 1600 px, re-encoded as JPEG at quality 0.85, with `imageOrientation: 'from-image'`.
- Copy, exactly:
  - "Change photo"
  - "Remove photo"
  - "This photo couldn't be used"
  - "Recipe saved, but the cover didn't upload. Try Save again."
- Commits: one per task, made only after the user has manually tested the task and confirmed.

## Review Focus

1. **A cover set or removed while the recipe is deleted at the same moment.** The row update matches nothing, so the stored object must be deleted and the route must return 404. Pinned by the Task 2 test "PUT cover on a recipe deleted mid-request".
2. **A cover-only change, or a second Save after a partial failure.** Save must not resend `PUT /v1/recipes/:id`. Pinned by Task 4 tests "cover-only change skips recipe PUT" and "retry after cover failure only resends the cover".
3. **A portrait iPhone photo with EXIF rotation.** It must appear upright. Pinned by the Task 3 test that `createImageBitmap` is called with `{ imageOrientation: 'from-image' }`, plus manual testing on the phone.
4. **Picking a photo, then Cancel.** The "Discard changes?" prompt must appear even though no text field changed. Pinned by the Task 4 test "picking a photo marks the form dirty".
5. **A recipe with a cover but no upload** (`upload_id` null). The list and detail must still return the cover. Pinned by the Task 1 test "cover without upload".

---

### Task 1: Cover data model and picture precedence (backend)

**Files:**
- Modify: `src/db/schema.ts`. Add the `coverSource` pgEnum, the `coverStorageKey` and `coverSource` columns, and a `check('recipes_cover_pair', …)`.
- Create: `drizzle/0002_recipe_cover.sql`, plus its meta snapshot and journal entry, using `npx drizzle-kit generate --name recipe_cover`.
- Modify: `src/api-types.ts`. Add `COVER_SOURCES`, `CoverSource` and `RecipeCover`, and add `cover: RecipeCover | null` to `RecipeDetail`.
- Modify: `src/recipes/repository.ts`. Change `thumbnails()` (or a new `pictureUrls()`), `toDetail` and `deleteRecipe`.
- Modify: `src/recipes/routes.ts`. The DELETE route best-effort deletes the cover object.
- Test: `test/recipes.test.ts`, `test/api-types.test.ts`

**Interfaces:**
- Produces:
  - In `src/api-types.ts`:
    ```ts
    export const COVER_SOURCES = ['uploaded', 'generated'] as const;
    export type CoverSource = (typeof COVER_SOURCES)[number];
    export interface RecipeCover { url: string; source: CoverSource }
    // RecipeDetail gains: cover: RecipeCover | null;
    ```
  - In `src/db/schema.ts`: `coverSource` (pgEnum `cover_source`), plus `recipes.coverStorageKey` (text, nullable) and `recipes.coverSource` (nullable).
  - `deleteRecipe(deps, id): Promise<{ coverStorageKey: string | null }>`. It used to return `void`. The route deletes the key after the delete.
  - `toDetail(deps, row)` is still the single place that builds `RecipeDetail`. Task 2 reuses it.

- [ ] **Step 1: Write the failing tests** in `test/recipes.test.ts`. Seed covers with SQL (`UPDATE recipes SET cover_storage_key=$2, cover_source='uploaded' WHERE id=$1`). Add a `seedCover(id, key)` helper that also `put`s the object in the test's memory storage. Keep the storage in a variable in `beforeEach` so tests can inspect `storage.keys()`.
  - `test('cover wins over screenshot in list and detail')`:
    - set up a recipe with `seedUpload(2)` and cover `covers/<id>/a.jpg`
    - the list item's `thumbnailUrl` is `'memory://covers/<id>/a.jpg'`
    - the detail's `thumbnailUrl` is the same, and `cover` equals `{ url: 'memory://covers/<id>/a.jpg', source: 'uploaded' }`
    - the detail's `screenshots` still has length 2
  - `test('cover without upload')`: `upload_id` is null and the cover is set, so the list and detail `thumbnailUrl` are the cover URL.
  - `test('no cover: detail.cover is null and thumbnail falls back to screenshot or null')`.
  - `test('cover pair check constraint')`: `UPDATE recipes SET cover_source='uploaded'` with the key still null rejects (`pool.query` throws).
  - `test('DELETE recipe deletes its cover object')`: after the delete, `storage.keys()` no longer contains the cover key, and the screenshot keys are still there if they had been put.
  - In `test/api-types.test.ts`, the test `COVER_SOURCES matches the cover_source enum`: `expect([...COVER_SOURCES]).toEqual(coverSource.enumValues)`.

- [ ] **Step 2: Run the tests** with `npx vitest run test/recipes.test.ts test/api-types.test.ts`. Expected: FAIL, because the column `cover_storage_key` does not exist and the `COVER_SOURCES` export is missing.

- [ ] **Step 3: Implement the schema and migration.**
  - Add the enum and columns to `schema.ts`, with the check `(cover_storage_key IS NULL) = (cover_source IS NULL)`.
  - Run `npx drizzle-kit generate --name recipe_cover`, then read the generated SQL. It must only create the type, add the two columns, and add the constraint. It must not touch the `search` column from `0001`.
  - Apply the migration with `npm run db:migrate`. The test global setup migrates too.

- [ ] **Step 4: Implement precedence in `repository.ts`.**
  - In the list, presign `coverStorageKey` for rows that have one. Only look up position-0 screenshots for the rows without a cover.
  - In `toDetail`, set `cover` from the row, and set `thumbnailUrl` to `cover?.url ?? the position-0 screenshot url ?? null`.
  - `deleteRecipe` returns the deleted row's `coverStorageKey`.
  - The DELETE route calls `deps.storage.delete([key]).catch((err) => request.log.warn({ err, key }, 'cover delete failed'))` when the key is set.

- [ ] **Step 5: Run the backend checks.**
  - `npx vitest run`: all pass. The 131 existing tests plus the new ones.
  - `npm run typecheck`: clean.
  - `cd web && npx tsc --noEmit`: expect errors only where `RecipeDetail` literals lack `cover`. Fix them by adding `cover: null` to `detail()` in `web/test/utils.tsx`.
  - Then run `cd web && npx vitest run`, which must pass.

- [ ] **Step 6: Manual check, then commit after the user confirms.** Rebuild with `docker compose up -d --build api`; on startup the migration runs. Recipes look the same as before. Then commit:
  ```bash
  git add src drizzle test web/test/utils.tsx
  git commit -m "feat(api): recipe cover column and picture precedence"
  ```

---

### Task 2: `PUT` and `DELETE /v1/recipes/:id/cover` (backend)

**Files:**
- Create: `src/recipes/cover.ts`, the service: `setCover` and `removeCover`.
- Modify: `src/recipes/routes.ts`, to add the two routes.
- Test: create `test/recipe-cover.test.ts`, copying the `beforeAll`/`beforeEach` harness from `test/recipes.test.ts` and using `multipartBody` from `test/helpers/multipart.ts` with `fieldName = 'file'`.

**Interfaces:**
- Consumes: `toDetail` from Task 1 (export it from `repository.ts`), `detectImageType`, and `ScreenshotStorage`.
- Produces:
  ```ts
  // src/recipes/cover.ts
  export async function setCover(deps: AppDeps, id: string, data: Buffer):
    Promise<{ recipe: RecipeDetail; replacedKey: string | null }>;
  export async function removeCover(deps: AppDeps, id: string):
    Promise<{ recipe: RecipeDetail; removedKey: string | null }>;
  ```
  - The route best-effort deletes `replacedKey` or `removedKey`, using the Task 1 pattern.
  - Both throw `AppError(404, 'not_found', 'Recipe not found')` for an unknown id.

- [ ] **Step 1: Write the failing tests** in `test/recipe-cover.test.ts`. Use the PNG and JPEG fixture bytes from `test/helpers/fixtures.ts`.
  - `PUT cover stores object and returns detail`:
    - the response is 200, `cover.source` is `'uploaded'`, and `thumbnailUrl === cover.url`
    - `storage.keys()` contains exactly one key that matches `^covers/<id>/[0-9a-f-]{36}\.png$`
    - `edited` is true, and `updatedAt` is greater than before
  - `PUT cover twice replaces`:
    - the second key differs from the first
    - the first key is gone from storage, and only one `covers/` key remains
  - `DELETE cover falls back and removes object`:
    - the response is 200, `cover` is null, and `thumbnailUrl` is the screenshot URL
    - the storage key is removed
    - a second DELETE is 200 again (idempotent)
  - `PUT cover rejects`, as a `test.each`:
    - field `files` instead of `file`: 400 `validation_error`
    - two files: 400 `validation_error`
    - an extra text field: 400 `validation_error`
    - a non-multipart body: 400 `validation_error`
    - text bytes `Buffer.from('hello')`: 415 `unsupported_image_type`
    - for each case, `storage.keys()` has no `covers/` key afterwards
  - `PUT cover oversize -> 413 cover_too_large`: build the app with `testConfig({ maxScreenshotBytes: 100 })`, or whatever override `test/helpers/config.ts` supports, and send 200 bytes of PNG.
  - `PUT/DELETE cover unknown or malformed id -> 404`, with nothing stored.
  - `PUT cover on a recipe deleted mid-request -> 404, object cleaned up`:
    - wrap the memory storage so `put` deletes the recipe row (`DELETE FROM recipes WHERE id=$1`) before storing
    - expect 404 and no `covers/` key left

- [ ] **Step 2: Run the new tests** with `npx vitest run test/recipe-cover.test.ts`. Expected: FAIL with 404 `Route not found`.

- [ ] **Step 3: Implement the routes and the `setCover`/`removeCover` service.**
  - **Route `PUT`:**
    - Check that the id is a UUID, or 404, using the existing `recipeId()`.
    - Require multipart.
    - Read the parts exactly as `POST /v1/uploads` does: any `field` part, a wrong fieldname or a second file gives 400.
    - Map `FST_REQ_FILE_TOO_LARGE` to `413 cover_too_large`, and other parse errors to 400 `Malformed multipart body`.
    - Factor the shared `errorCode` and `hasStatusCode` out of `src/uploads/routes.ts` into `src/http/multipart.ts` and import them in both route files.
  - **`setCover`:**
    - Check that the recipe exists, or 404.
    - Run `detectImageType`, or 415.
    - Put `covers/${id}/${randomUUID()}.${ext}`.
    - Update the row: set the key, `cover_source='uploaded'`, `edited=true` and `updated_at=now()`, and return the old key with `RETURNING`. Capture the old key with a CTE, or select it `FOR UPDATE` in a transaction first.
    - If no row was updated, delete the new object and throw 404.
  - **`removeCover`:** the same update with nulls, returning the old key. If there was no cover, return `removedKey: null` without bumping `updated_at`.
  - **Route `DELETE`:** returns 200 with the detail.

- [ ] **Step 4: Run the backend checks.** `npx vitest run` and `npm run typecheck`: all pass, including `test/uploads-create.test.ts` after the helper move.

- [ ] **Step 5: Manual check, then commit after the user confirms.** Rebuild `api`, then:
  ```bash
  curl -s -X PUT -F file=@some.jpg https://macbook-pro.taild956fa.ts.net/v1/recipes/<id>/cover | jq .cover
  ```
  - The returned URL opens in the browser.
  - The phone's recipe grid shows the photo after a pull to refresh. The recipe header still shows the screenshot until Task 4.
  - `curl -X DELETE …/cover` reverts it.

  Then commit:
  ```bash
  git add src test
  git commit -m "feat(api): set and remove recipe cover"
  ```

---

### Task 3: Cover API client, mutation and image shrinking (web)

**Files:**
- Modify: `web/src/api/endpoints.ts`, `web/src/queries/recipes.ts`
- Create: `web/src/upload/shrinkImage.ts`
- Test: `web/test/api.test.ts`, `web/test/queries.test.tsx`, and create `web/test/shrinkImage.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // endpoints.ts
  export function setCover(id: string, image: Blob): Promise<RecipeDetail>; // PUT multipart, field 'file', filename 'cover.jpg'
  export const removeCover: (id: string) => Promise<RecipeDetail>;          // DELETE
  // queries/recipes.ts
  export function useSaveCover(): UseMutationResult<RecipeDetail, Error, { id: string; change: CoverChange }>;
  // edit/cover.ts (new, tiny), or co-located in queries/recipes.ts
  export type CoverChange = { kind: 'set'; image: Blob } | { kind: 'remove' };
  // upload/shrinkImage.ts
  export const COVER_MAX_EDGE = 1600;
  export const COVER_QUALITY = 0.85;
  export async function shrinkImage(file: File): Promise<Blob>;
  ```
  - `useSaveCover` succeeds the same way `useUpdateRecipe` does: it sets the detail query data and invalidates `recipeKeys.lists()`. Extract that into one shared `onRecipeSaved(qc, recipe)` helper used by both.
  - `shrinkImage` throws `CoverImageError` (exported) when the photo can't be decoded and is over 10 MB. Under 10 MB, it returns the original `file` instead.

- [ ] **Step 1: Write the failing tests.**
  - **`api.test.ts`:**
    - `setCover` sends `PUT /v1/recipes/r1/cover` with a `FormData` body whose `get('file')` is a Blob
    - `removeCover` sends `DELETE /v1/recipes/r1/cover`
  - **`queries.test.tsx`:** after `useSaveCover().mutate({ id: 'r1', change: { kind: 'remove' } })` succeeds, the detail cache for `r1` holds the response and the list queries are invalidated. Mirror the existing `useUpdateRecipe` test.
  - **`shrinkImage.test.ts`:** stub `createImageBitmap` and `OffscreenCanvas`, or a `document.createElement('canvas')` with a mocked `getContext` and `toBlob`. Then:
    - for a 4000×3000 photo, the canvas is 1600×1200, the output type is `image/jpeg`, and the quality passed is `0.85`
    - for a 3000×4000 photo, the canvas is 1200×1600
    - for an 800×600 photo, the canvas is 800×600, never upscaled
    - `createImageBitmap` was called with `(file, { imageOrientation: 'from-image' })`
    - when decoding rejects for a 2 MB file, it resolves to the same `file` object
    - when decoding rejects for an 11 MB file, it rejects with `CoverImageError`

- [ ] **Step 2: Run the tests** with `cd web && npx vitest run test/api.test.ts test/queries.test.tsx test/shrinkImage.test.ts`. Expected: FAIL on the missing exports.

- [ ] **Step 3: Implement.**
  - `shrinkImage`: scale = `Math.min(1, COVER_MAX_EDGE / Math.max(w, h))` and round the dimensions. Use `document.createElement('canvas')` with `toBlob`, which Safari supports. Close the bitmap.
  - Keep `CoverChange` in `web/src/edit/cover.ts`, so the Edit screen and the query hook both import it from one place.

- [ ] **Step 4: Run the web checks.** `cd web && npx vitest run && npx tsc --noEmit`: all pass.

- [ ] **Step 5: Manual check, then commit after the user confirms.** No UI changes yet; there's nothing to test on the phone. Then commit:
  ```bash
  git add web/src web/test
  git commit -m "feat(web): cover API client and image shrinking"
  ```

---

### Task 4: Cover block on the Edit screen and in the recipe header (web)

**Files:**
- Create: `web/src/edit/CoverField.tsx`, the preview plus Change and Remove buttons. It's presentational.
- Modify:
  - `web/src/screens/EditScreen.tsx`: cover state, dirty check and save sequence.
  - `web/src/screens/RecipeScreen.tsx:141`: the header uses `r.thumbnailUrl`. Add `object-top` only when `r.cover` is null, because screenshots read best from the top and photos from the centre.
- Test: `web/test/EditScreen.test.tsx`, `web/test/RecipeScreen.test.tsx`

**Interfaces:**
- Consumes: `useSaveCover`, `CoverChange` and `shrinkImage`/`CoverImageError` from Task 3, and `RecipeDetail.cover` from Task 1.
- Produces:
  ```ts
  // CoverField.tsx
  export function CoverField(props: {
    src: string | null;          // preview: picked object URL, else saved cover/thumbnail
    canRemove: boolean;
    busy: boolean;               // shrinking in progress
    onPick: (file: File) => void;
    onRemove: () => void;
  }): JSX.Element;
  ```

- [ ] **Step 1: Write the failing tests.**
  - Extend `setup()` in `EditScreen.test.tsx` so requests to URLs ending in `/cover` are routed to a `coverResponse` option, which defaults to `jsonResponse({ ...recipe, cover: { url: 'https://img/c.jpg', source: 'uploaded' } })`. The existing `PUT` branch must not match `/cover`.
  - Mock `../src/upload/shrinkImage` with `vi.mock`, so that `shrinkImage` resolves to `new Blob(['x'], { type: 'image/jpeg' })`.
  - Stub `URL.createObjectURL` and `URL.revokeObjectURL`.
  - Tests:
    - `shows current picture`: the cover `img` has `src` equal to `recipe.thumbnailUrl`, and "Remove photo" is absent when `cover` is null.
    - `picking a photo marks the form dirty`:
      - `fireEvent.change` the file input (label "Change photo") with a `File`
      - the preview `src` becomes the object URL
      - clicking Cancel shows the "Discard changes?" dialog
    - `cover-only change skips recipe PUT`: pick a photo, then Save. The fetch calls contain exactly one `PUT` to `/v1/recipes/r1/cover` and none to `/v1/recipes/r1`, and the app navigates to "Recipe page".
    - `text and cover change: recipe PUT then cover PUT, in order`.
    - `remove photo sends DELETE`: with `detail({ cover: { url: 'https://img/c.jpg', source: 'uploaded' } })`, click "Remove photo", then Save. Expect `DELETE /v1/recipes/r1/cover` and no `DELETE /v1/recipes/r1`.
    - `cover failure keeps the screen open`:
      - the cover response is `jsonResponse({ error: { code: 'internal_error', message: 'x' } }, 500)`
      - edit the title, pick a photo, then Save
      - the screen stays on Edit, and the toast text is exactly "Recipe saved, but the cover didn't upload. Try Save again."
    - `retry after cover failure only resends the cover`: continuing the previous test, switch the cover response to success, then Save again. Exactly one recipe `PUT` was made overall, there are two cover `PUT`s, and the app navigates away.
    - `unusable photo`: `shrinkImage` rejects with `CoverImageError`. The alert shows "This photo couldn't be used", and the form stays not dirty.
  - **`RecipeScreen.test.tsx`:** `header shows cover when present`. The header `img` `src` is the cover URL even though `screenshots[0].url` differs.

- [ ] **Step 2: Run the tests** with `cd web && npx vitest run test/EditScreen.test.tsx test/RecipeScreen.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - **In `EditForm`:**
    - Add `const [cover, setCover] = useState<{ change: CoverChange; preview: string | null } | null>(null)`.
    - `dirty = textDirty || cover !== null`, where `textDirty` is the existing JSON comparison.
    - Make `initial` settable, so that after a successful text save it becomes the saved form and a retried Save skips the recipe `PUT`.
    - Revoke the preview object URL on replace and on unmount.
  - **The save sequence** is `async`, using `mutateAsync`:
    1. Validate.
    2. If `textDirty`, call `update`, then set `initial`.
    3. If `cover`, call `saveCover`. On failure, `showToast(...)` and return.
    4. `leave(true)`.
  - Disable Save while either mutation is pending, and while shrinking.
  - **`CoverField`:**
    - The preview is a `RemoteImage` with `aspect-video w-full rounded-2xl`. A picked photo has a `blob:` URL, which `RemoteImage` renders like any other.
    - The file `input` has `accept="image/*"` and is visually hidden inside a `label` with the text "Change photo".
    - Show "Remove photo" only when `canRemove`, which means a cover is saved and not pending removal, or a photo is picked.
    - Render it as the first child of the form `div`, above Title, under a `Field`-style label "Cover".
  - **In `RecipeScreen`:** the header `src` becomes `r.thumbnailUrl`, and the `object-top` class becomes conditional on `!r.cover`.

- [ ] **Step 4: Run the web checks.** `cd web && npx vitest run && npx tsc --noEmit && npm run build`: all pass.

- [ ] **Step 5: Manual check on the phone, then commit after the user confirms.** Run `docker compose up -d --build web` and reopen the PWA. Check:
  - a library photo
  - a camera photo
  - a portrait photo is upright
  - the grid, search results and header show the cover
  - Remove brings the screenshot back
  - picking a photo then Cancel prompts to discard

  Then commit:
  ```bash
  git add web/src web/test
  git commit -m "feat(web): set a recipe cover photo from the Edit screen"
  ```
