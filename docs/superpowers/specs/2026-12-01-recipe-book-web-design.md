# Recipe Book Web App (PWA) — Design

Date: 2026-12-01
Status: Approved 2026-12-01

## Intent

The recipe-book backend (this repo) turns recipe screenshots into structured, searchable
recipes. It has no client yet. This adds the first one: a phone-first web app, installed to
the iPhone home screen as a PWA, used in two moments:

1. **Capture.** While scrolling social media, the user sees a recipe, screenshots it, and
   wants it saved in a few taps without waiting. Extraction already runs in the background.
2. **Cook.** Later, in the kitchen, the user follows the recipe on the phone. Today's pain
   points (user's words): *losing my place in the steps* and *the screen dimming*.

This is a proof of concept. If it feels good to use, a React Native app comes next, so the
non-UI layers (API client, types, data hooks) should be portable to React Native.

Mockups: [`docs/design/recipe-book-mobile-app.pdf`](../../design/recipe-book-mobile-app.pdf)
(user-provided, light and dark). Where this doc and the mockups disagree, this doc wins.

## Goals

- Installable to the iPhone home screen, full-screen, with its own icon.
- Upload 1–5 screenshots (ordered) from the iOS photo picker; return to scrolling immediately.
- See upload status (processing, done, no recipe, failed) and retry failed / no-recipe uploads.
- Browse recipes newest first with infinite scroll; search by title or ingredient.
- View a recipe in full, including its original screenshots.
- Cooking mode: screen stays awake, current step is tracked, ingredients can be crossed off,
  and the place is remembered.
- Edit and delete a recipe.
- Light and dark themes following the system setting.

## Non-goals (POC)

- Any backend change. The frontend is built against the API exactly as it is today. (User decision)
- Features in the mockups that the API does not support, dropped for now (user decision):
  filter chips ("Under 30 min", "Chicken"), the All / Titles / Ingredients search toggle,
  the total recipe count ("24 recipes"), matched-ingredient snippets in search results,
  dismissing an upload, per-step "Cut off in screenshot" badges, and cover-image cropping.
- In-app photo grid on the Add screen. A web app cannot browse the photo library; the iOS
  picker is used instead. (iOS constraint)
- iOS share-sheet capture. Web apps cannot be share targets on iOS; comes with React Native. (User decision)
- Offline use of recipes. (Claude's call; see "Left to the builder")
- Uploads surviving an unreachable backend. Everything runs on the Mac; if it is asleep or
  Tailscale is off, the upload fails with a clear error and Retry works only while the app
  stays open. No on-device upload queue, no always-on hosting. (User decision)
- Auth. The backend has none and must stay on a private network.
- Desktop-optimised layout. It should work on a laptop browser, but the phone layout is the design.

## Anti-goals

- Losing an upload. If sending the screenshots fails, the user must see it and be able to retry
  while the app is open, not get a silent no-op.
- Exposing the API to the public internet.
- A rough, web-page-in-a-browser feel. The POC exists to judge whether the app feels good on
  the phone; tap targets, safe areas, and transitions matter.

## Constraints

- iPhone, Safari, installed as a home-screen web app. iOS 18.4 or later, the first version where
  the screen wake lock works in home-screen apps. No NoSleep-style video fallback. (Claude's call)
- HTTPS is required for installation, service worker and the screen wake lock.
- Must work with the backend API as it is (README "API" table). Notable shapes:
  - `GET /v1/recipes?q=&cursor=&limit=` returns summaries: `id, title, servings, prepMinutes,
    cookMinutes, totalMinutes, source, thumbnailUrl, createdAt`, plus a cursor. No total count.
  - `GET /v1/recipes/:id` adds `description, ingredientGroups, steps (string[]), notes,
    warnings (string[], whole recipe), private, edited, uploadId, updatedAt, screenshots`.
  - `PUT /v1/recipes/:id` takes snake_case: `title, description, servings, prep_minutes,
    cook_minutes, total_minutes, source, ingredient_groups, steps, notes, private` (strict).
  - Ingredient: `quantity, quantity_max, unit (fixed enum), name, preparation, original_text`.
  - `GET /v1/uploads/:id` returns `status (pending|processing|succeeded|no_recipe|failed),
    failureCode, noRecipeReason, warnings, attempts, createdAt, updatedAt, screenshots, recipeIds`.
  - Screenshot URLs are short-lived presigned S3 URLs built from `S3_PUBLIC_ENDPOINT`.
- `POST /v1/uploads` is multipart, field `files`, png/jpeg/webp, ≤10 MB each, order = page order.

## Approaches considered

- **A. React + Vite PWA (chosen by user).** Static files talking to the existing API.
  Fastest path to a good-feeling POC. API client, types and TanStack Query hooks carry over
  to React Native; screens are rebuilt for native.
- **B. Expo (React Native) targeting web now.** No rewrite later, but weaker PWA support
  (manual installability, no standard service worker story) and React Native layout
  primitives on the web make the POC slower and rougher. Rejected: the POC decides whether
  native is worth it.
- **C. Next.js.** Server rendering and API routes duplicate the Fastify backend and add a
  Node server to run. Rejected.

## Design

### Stack (user chose React + Vite; libraries are Claude's call)

- React, TypeScript, Vite.
- `vite-plugin-pwa`: manifest, icons, service worker for the app shell only (no API caching).
- TanStack Query: fetching, caching, infinite list, upload polling.
- React Router.
- Tailwind CSS, with the palette from the mockups as theme tokens and `prefers-color-scheme` dark mode.
- zod: reuse the backend's request schema for the edit form (`RecipeUpdateSchema`, `unitSchema`).

### Where it lives (Claude's call)

A `web/` folder in this repo with its own `package.json`. It imports shared types and zod
schemas from `../src` (types for API responses, `RecipeUpdateSchema` and `unitSchema` for the
form) so the client cannot drift from the API. The backend's own build is unchanged.

The response types (`RecipeSummary`, `RecipeDetail` in `src/recipes/repository.ts`,
`UploadView` in `src/uploads/service.ts`) currently sit in files that import drizzle, pg and
S3. They move into a dependency-free `src/api-types.ts`, re-exported from their old locations.
This is a type-only move with no runtime change, the one exception to "no backend change", so
`web/` (and later React Native) never pulls in the backend's dependency graph. `src/recipes/schemas.ts`
and `src/extractor/schemas.ts` already depend only on zod and are imported as-is. (Claude's call)

Layering, so it ports to React Native:

- `web/src/api/`: typed fetch client, one function per endpoint, error envelope parsing. No DOM.
- `web/src/queries/`: TanStack Query hooks (`useRecipes`, `useRecipe`, `useUpload`, …). No DOM.
- `web/src/cooking/`: cooking progress state (current step, crossed-off ingredients) as a
  plain store with a storage adapter (localStorage now, AsyncStorage later).
- `web/src/screens/`, `web/src/components/`: web UI.

### Hosting and network (Claude's call)

- **Dev:** Vite dev server; `/v1` proxied to `http://localhost:3000`.
- **Phone:** Tailscale on the Mac and the iPhone. A `web` service (nginx) is added to
  `docker-compose.yml`. It serves `web/dist` with SPA fallback and proxies `/v1` to `api`.
  `tailscale serve` exposes nginx at `https://<machine>.<tailnet>.ts.net`, so the app and the
  API share one HTTPS origin (no CORS).
- **Screenshot images:** presigned URLs currently point at `http://localhost:8333`, which the
  phone cannot reach and which an HTTPS page would block as mixed content. Plan: expose
  SeaweedFS on a second Tailscale HTTPS port (e.g. `:8443`) and set `S3_PUBLIC_ENDPOINT` to it.
  This is configuration only. **Risk:** SigV4 signs the host; the builder must verify a
  presigned URL loads through the Tailscale proxy as the first task. If it does not, fall back
  to an nginx location that proxies to SeaweedFS while preserving the signed `Host` header.
- README gains a "Use it on your phone" section (Tailscale install, `tailscale serve` commands,
  Add to Home Screen).

### Navigation

Bottom tab bar: **Recipes**, **Add**, **Uploads** (dot badge when any upload is pending or
processing). Recipe detail and edit are pushed screens over the Recipes tab. Respect iOS safe
areas (notch, home indicator).

### Screens

**Recipes** (mockup p.1)
- Large "Recipes" title, search field. No count, no filter chips, no filter icon.
- "Extracting N upload(s)… View" row when uploads are in flight; View opens Uploads.
- List newest first, infinite scroll (`limit` 20). First item large card, then a two-column
  grid as in the mockup: thumbnail (first screenshot, cropped `object-cover`), title
  ("Untitled recipe" in italics when null), total time chip, servings · source.
- Floating "+" button opens Add.
- Empty state for no recipes yet, with an "Add a recipe" button.

**Search** (mockup pp.2–3)
- Tapping search enters search mode with Cancel. Query is debounced (~300 ms) and sent as `q`.
- Results as compact rows: thumbnail, title with matched words highlighted, time · servings.
  No ingredient snippet line (API does not return ingredients in the list). No bottom toggle.
- Swipe a row left for Edit and Delete (delete confirms).
- No-results state as on p.3 (Add a recipe / Clear search) with **recent searches** (last 5,
  stored on the device).

**Add** (mockup p.4, changed)
- "Choose screenshots" opens the iOS picker (`<input type="file" accept="image/png,image/jpeg,image/webp" multiple>`; iOS converts other formats to JPEG).
- Selected strip with page numbers, drag to reorder, × to remove, "+ Add" tile while under 5.
  No in-app photo grid.
- Client-side checks before sending: 1–5 files, ≤10 MB each, with clear messages.
- "Extract recipe" sends `POST /v1/uploads` in page order. On `202`, clear the selection,
  show a toast ("Extracting… you'll find it in Uploads"), and go to Recipes.
- If sending fails (network, 4xx/5xx), keep the selection on screen with the error message
  and a Retry button. Files live only in memory, so this works while the app stays open.

**Uploads** (mockup p.5)
- Paginated list from `GET /v1/uploads`, newest first, grouped "In progress" / "Recent".
- In progress (`pending`/`processing`): spinner, screenshot count, relative time, an
  indeterminate progress bar (no real progress exists).
- Done: "Done · N recipes", each recipe title linking to it (titles fetched per `recipeId`).
- No recipe found: `noRecipeReason` shown, Retry. No Dismiss.
- Failed: a human message mapped from `failureCode`, Retry.
- Polling: while any visible upload is pending/processing, refetch every 3 s; stop when none
  are. When an upload finishes, invalidate the recipe list so new recipes appear.

**Recipe detail + cooking mode** (mockup p.6, plus cooking additions)
- Header image from the first screenshot; back, edit, and "…" (Delete) buttons.
- Source line, "Edited" badge when `edited`, title, description, Prep / Cook / Total / Serves
  (omit missing ones).
- Warnings as one banner at the top with "Check the original" linking to the screenshots.
- Ingredients grouped by `ingredientGroups[].name`; quantity column (render `quantity`,
  `quantity_max` as a range, unicode fractions for common values), unit, name, preparation in
  muted text. Fall back to `original_text` when `name` is empty.
- Steps numbered, notes, "View original screenshots (N)" opening a full-screen swipeable viewer.
- Footer: Added / Edited dates.
- **Cooking mode is always on while a recipe is open** (Claude's call, matches the user's
  pain points without an extra tap):
  - Screen wake lock acquired on open, re-acquired when the app returns to the foreground,
    released on leave. If unsupported, fail silently.
  - Tap a step to make it current: current step highlighted, earlier steps dimmed. A sticky
    "Next step" button at the bottom (thumb reach) advances; it hides when no step is current.
  - Tap an ingredient to cross it off.
  - Progress (current step, crossed-off ingredients) saved per recipe on the device. On return,
    the recipe opens where it was left, with a "Reset" action. Progress older than 24 h is
    cleared automatically.
  - Large type and tap targets (≥44 pt) in the steps and ingredients.

**Edit** (mockup p.7, trimmed)
- Cancel / Save header. Fields: title, description, servings (free text in the API; the
  mockup's − / + stepper applies when the value is a plain number, otherwise a text field),
  prep / cook / total minutes, source.
- Ingredient groups: group name, remove group, add group. Each ingredient: quantity, unit
  (picker from the API's unit enum, plus "none"), name, preparation; drag to reorder; add.
- Steps: plain text areas (one per step), drag to reorder, add, remove. (Fixes the mockup's
  `[object Object]`.)
- Notes: one text area per note, add, remove.
- Private toggle. Delete recipe (confirms).
- Save sends the full `PUT` body built from the form, validated with `RecipeUpdateSchema`.
  On success, update the cache and return to the recipe. On error, show it and keep the form.
- Leaving with unsaved changes asks to confirm.
- No cover-image crop.
- When editing quantity, `original_text` is kept as-is (the backend requires it); the UI no
  longer shows it once `name` is set.

### Errors and states

- Every screen has loading (skeletons), empty and error states (message + Retry).
- API errors use the `{ error: { code, message } }` envelope; show `message`.
- Presigned image URLs expire. If an image fails to load, refetch the owning query once.
- When the API is unreachable (e.g. Tailscale off), show "Can't reach your recipe book. Is
  Tailscale on?" instead of a generic error.

### Testing

- Vitest + React Testing Library for the API client, query hooks, cooking-progress store,
  edit-form ↔ `PUT` body mapping, and quantity formatting.
- Manual test on the iPhone after each task (per the user's standing preference).

## Left to the builder

- Exact Tailwind tokens and component structure, matching the mockups.
- Drag-and-drop library (e.g. dnd-kit) and swipe-row implementation.
- App icon and splash (a simple placeholder is fine).
- Whether to add a caching service worker for recipes later (out of scope now).
- Toast and confirm-dialog components.
