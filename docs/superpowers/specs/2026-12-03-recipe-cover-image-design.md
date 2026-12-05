# Recipe Cover Image — Design

Date: 2026-12-03
Status: Approved 2026-12-03

## Intent

Today a recipe's picture, on its card in the list and at the top of the recipe page, is
the first screenshot of the upload it came from. Those screenshots are mostly captions,
on-screen text and app chrome, so the recipe grid looks messy (user's words: "screenshots
look messy with the text etc").

This adds a **cover image** per recipe, in two phases:

1. **Phase 1 (this doc, to build now):** the user uploads their own cover from the Edit screen.
2. **Phase 2 (outlined here, designed in detail later):** after extraction, a background job
   generates a realistic photo of the dish with Google's Nano Banana (Gemini image) model
   and uses it as the default cover.

Phase 1 lays the shared foundation (column, storage, precedence, API shape) so phase 2 only
adds the generator.

## Decisions (user)

- Both features are wanted; build the upload first, then generation. (2026-12-03)
- Generation runs as a pg-boss job in the existing backend, not a separate service. (2026-12-03)

## Goals (phase 1)

- From the Edit screen, pick a photo from the iOS photo picker and make it the recipe's cover.
- Remove a custom cover, falling back to the first screenshot.
- The cover replaces the screenshot thumbnail everywhere a recipe picture appears: list
  cards (hero, tile, row), search results, and the recipe page header.
- Cover changes follow the Edit screen's existing Save / Cancel / "Discard changes?" rules.

## Non-goals (phase 1)

- Cropping, either of the new photo or of an existing screenshot (the mockup's "Change crop
  from screenshot"). The image is shown with `object-cover`, centred.
- Choosing one of the existing screenshots as the cover.
- AI generation (phase 2).
- Multiple covers or a gallery.

## Picture precedence

Wherever a recipe picture is shown:

1. the cover image, if the recipe has one
2. else the upload's first screenshot (today's behaviour)
3. else the plate placeholder

Phase 2 keeps this order. A user-uploaded cover is never replaced by a generated one.

## Backend

### Data

Migration `0002_recipe_cover.sql` adds to `recipes`:

| column | type | notes |
| --- | --- | --- |
| `cover_storage_key` | `text`, nullable | object key in the screenshot bucket |
| `cover_source` | enum `cover_source` (`uploaded`, `generated`), nullable | set together with the key; phase 1 only writes `uploaded` |

Both are null, or both are set (a check constraint enforces it).

### Storage

- Same bucket and `ScreenshotStorage` as the screenshots.
- Key: `covers/<recipeId>/<random uuid>.<ext>`. Every new cover gets a **new key**. This
  matters: the web app's `RemoteImage` identifies images by URL path, so a reused key would
  keep showing the old picture after a change.
- When a cover is replaced or removed, the old object is deleted **after** the database
  update commits. Deleting is best effort: a failure is logged, not returned to the client
  (an orphaned object is harmless; a recipe pointing at a missing object is not).
- Deleting a recipe deletes its cover object the same way. Screenshots are untouched, as today.

### API

**`PUT /v1/recipes/:id/cover`**: sets or replaces the cover.

- `multipart/form-data`, a single file in the field `file`. No other fields or files.
- PNG, JPEG or WebP, detected from the bytes with the existing `detectImageType`.
- At most `MAX_SCREENSHOT_BYTES` (10 MB), reusing the existing multipart limit.
- Sets `cover_source = 'uploaded'`, bumps `updated_at`, and sets `edited = true`.
- Returns `200` with the full `RecipeDetail`.
- Errors:
  - `404 not_found` for an unknown recipe (checked before storing anything)
  - `400 validation_error` for a wrong field, extra parts or a malformed body
  - `413 cover_too_large` for an oversize file
  - `415 unsupported_image_type` (the code uploads already use) for anything that isn't PNG, JPEG or WebP
- Order: validate the body, store the object, update the row. If the update fails (for
  example the recipe was deleted meanwhile), delete the stored object.

**`DELETE /v1/recipes/:id/cover`**: removes the cover.

- Clears both columns, bumps `updated_at`, deletes the old object, and returns `200` with
  the `RecipeDetail`.
- Idempotent: removing when there is no cover returns `200` as well.

**`PUT /v1/recipes/:id`** is unchanged and does not touch the cover.

### Response shapes (`src/api-types.ts`)

- `RecipeSummary.thumbnailUrl` keeps its name and now follows the precedence above.
- `RecipeDetail` gains a new field:

  ```ts
  cover: { url: string; source: 'uploaded' | 'generated' } | null;
  ```

  `thumbnailUrl` on the detail also follows the precedence. The Edit screen uses `cover` to
  know whether there is a custom cover to remove; phase 2 uses `source` for the "AI" badge.
- `thumbnails()` in the repository checks covers first, and only looks up screenshots for
  recipes without one.

## Web app

### Edit screen

A **Cover** block at the top of the form, above Title:

- A 16:9 preview of the current picture, following the precedence above. If the user has
  picked a new photo but not saved yet, the preview shows the new photo.
- **Change photo** opens the photo picker (`<input type="file" accept="image/*">`, one file).
  On iOS this offers Photo Library, Take Photo and Choose File, and converts HEIC to JPEG.
- **Remove photo** appears only when there is a custom cover, either saved or picked. After
  removal the preview shows the screenshot fallback.

### Shrinking before upload

A new iPhone photo is 3–5 MB at 12–48 MP. Before upload the app shrinks it in the browser:
the longest edge becomes at most 1600 px, it is re-encoded as JPEG at quality 0.85, and the
EXIF orientation is applied (`createImageBitmap` with `imageOrientation: 'from-image'`). The
result is typically 200–400 KB, which is quick on mobile data.

If shrinking fails (an image the browser can't decode), the original file is sent if it is
at most 10 MB, and otherwise the user sees "This photo couldn't be used".

### Save, Cancel and leaving the screen

The cover change is part of the form, like any field:

- Picking or removing marks the form dirty, so Cancel and leaving trigger "Discard changes?".
- **Save** runs in this order:
  1. `PUT /v1/recipes/:id` (only if a text field changed)
  2. then `PUT …/cover` or `DELETE …/cover` (only if the cover changed)
  3. then go back to the recipe.
- If step 1 fails, nothing is sent. If step 2 fails after step 1 succeeded, the Edit screen
  stays open, the text changes are kept as saved, the cover change is still pending, and a
  toast says "Recipe saved, but the cover didn't upload. Try Save again."
- While saving, the Save button is disabled.
- On success the recipe detail query and the recipe lists are invalidated, so the new cover
  shows on the recipe page and in the grid.

### Shared code

- `api/endpoints.ts`: `setCover(id, blob)` and `removeCover(id)`.
- `queries/recipes.ts`: `useSetCover` and `useRemoveCover`, sharing the existing
  invalidation used by `useUpdateRecipe`.
- `upload/shrinkImage.ts`: `shrinkImage(file) → Promise<Blob>`, which can be tested
  separately from the Edit screen.
- `RecipeCard` and the recipe header keep reading `thumbnailUrl`. Nothing changes for them.

## Testing

**Backend (Vitest, existing harness with Postgres and memory storage)**

- `PUT …/cover`:
  - stores the object and sets the columns
  - detail and list return the cover URL as `thumbnailUrl`, and `cover.source = 'uploaded'`
- Replacing a cover:
  - the key changes
  - the old object is deleted
- `DELETE …/cover`:
  - falls back to the screenshot
  - deletes the object
  - is idempotent
- Rejects:
  - an unknown recipe, with nothing stored
  - the wrong field name
  - two files
  - non-image bytes (`415`)
  - oversize (`413`)
- Deleting a recipe deletes its cover object.
- A recipe with no upload and no cover still returns `thumbnailUrl: null`.

**Web (Vitest and React Testing Library)**

- The Edit screen:
  - shows the current picture
  - picking a file shows a preview and marks the form dirty
  - Save calls the cover endpoint after the recipe update
  - Remove calls `DELETE`
  - a cover-only change skips `PUT /v1/recipes/:id`
  - a cover failure keeps the screen open and shows the toast
- `shrinkImage`: scales down, keeps the aspect ratio, and leaves small images at their size
  (canvas mocked).

**Manual, on the phone:** pick a photo from the library and one from the camera; check
portrait orientation; check the grid, search results and the recipe header; remove the cover
and see the screenshot again.

## Phase 2 outline (not for implementation yet)

- **Trigger:** after an extraction succeeds, a pg-boss job `generate-cover` is enqueued for
  each new recipe. Pending generation never blocks the recipe appearing.
- **Prompt:** the title, the description and the main ingredients, asking for a realistic,
  appetising photo of the plated dish with no text.
- **Model:** Nano Banana (Gemini image API), with the key in `.env` as `GEMINI_API_KEY`.
  Without a key, the job is skipped.
- **Result:** stored like an uploaded cover, with `cover_source = 'generated'`. The job does
  nothing if the recipe has gained an uploaded cover in the meantime.
- **Edit screen:** a **Regenerate** button.
- **UI:** generated covers get a small "AI" badge.
- **Failures:** retried by pg-boss; after the last attempt, the recipe keeps its screenshot
  thumbnail and the failure is logged.
- **Existing recipes:** a one-off script fills in covers for recipes created before phase 2.
- **Costs:** a few cents per image. The recipe text is sent to Google.
- **Open questions for phase 2:** the image style, whether generation re-runs when the title
  changes (current lean: no), and rate limits.
