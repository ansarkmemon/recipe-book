import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router';
import { unitSchema, type RecipeDetail, type Unit } from '../api/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorState, errorMessage } from '../components/ErrorState';
import { CloseIcon, LockIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { Skeleton } from '../components/Skeleton';
import { showToast } from '../components/Toast';
import { SortableList } from '../components/Sortable';
import type { CoverChange } from '../edit/cover';
import { CoverField } from '../edit/CoverField';
import {
  emptyIngredient,
  formToUpdate,
  newKey,
  recipeToForm,
  type FormErrors,
  type GroupForm,
  type IngredientForm,
  type RecipeForm,
} from '../edit/form';
import { formatUnit } from '../format/quantity';
import { useDeleteRecipe, useRecipe, useSaveCover, useUpdateRecipe } from '../queries/recipes';
import { CoverImageError, shrinkImage } from '../upload/shrinkImage';

export function EditScreen() {
  const { id = '' } = useParams();
  const recipe = useRecipe(id);
  if (recipe.isPending) {
    return (
      <div className="space-y-4 px-5 pt-[calc(env(safe-area-inset-top)+4rem)]" aria-label="Loading recipe">
        <Skeleton className="h-12" />
        <Skeleton className="h-24" />
        <Skeleton className="h-48" />
      </div>
    );
  }
  if (recipe.isError) {
    return (
      <main className="pt-[env(safe-area-inset-top)]">
        <ErrorState error={recipe.error} onRetry={() => void recipe.refetch()} />
      </main>
    );
  }
  return <EditForm key={recipe.data.id} recipe={recipe.data} />;
}

const input =
  'min-w-0 min-h-12 rounded-xl border border-line bg-card px-3 text-lg outline-none focus:border-accent aria-[invalid=true]:border-danger';
const label = 'mb-1.5 block text-sm font-semibold text-muted';
export const COVER_FAILED_MESSAGE = "Recipe saved, but the cover didn't upload. Try Save again.";
const UNUSABLE_PHOTO_MESSAGE = "This photo couldn't be used";

/** A cover change not yet saved, with the object URL previewing a picked photo. */
type PendingCover = { change: CoverChange; preview: string | null };

const addBtn = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-line bg-card font-semibold';

function EditForm({ recipe }: { recipe: RecipeDetail }) {
  const navigate = useNavigate();
  const location = useLocation();
  const update = useUpdateRecipe();
  const del = useDeleteRecipe();
  const saveCover = useSaveCover();
  // Becomes the saved form after a successful text save, so a retried Save only resends the cover.
  const [initial, setInitial] = useState(() => recipeToForm(recipe));
  const [form, setForm] = useState<RecipeForm>(initial);
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const leaving = useRef(false);
  const [cover, setCover] = useState<PendingCover | null>(null);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Revoke a picked photo's preview URL when it is replaced or the screen goes away.
  const preview = cover?.preview ?? null;
  useEffect(() => (preview ? () => URL.revokeObjectURL(preview) : undefined), [preview]);

  const textDirty = JSON.stringify(form) !== JSON.stringify(initial);
  const dirty = textDirty || cover !== null;
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && !leaving.current && currentLocation.pathname !== nextLocation.pathname,
  );

  const set = <K extends keyof RecipeForm>(k: K, v: RecipeForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setGroup = (gi: number, g: Partial<GroupForm>) =>
    setForm((f) => ({ ...f, groups: f.groups.map((x, i) => (i === gi ? { ...x, ...g } : x)) }));
  const setIngredient = (gi: number, ii: number, patch: Partial<IngredientForm>) =>
    setForm((f) => ({
      ...f,
      groups: f.groups.map((g, i) =>
        i === gi ? { ...g, ingredients: g.ingredients.map((x, j) => (j === ii ? { ...x, ...patch } : x)) } : g,
      ),
    }));

  const leave = (force = false) => {
    if (force) leaving.current = true;
    if (location.key !== 'default') void navigate(-1);
    else void navigate(`/recipes/${recipe.id}`, { replace: true });
  };

  const firstScreenshot = recipe.screenshots.find((s) => s.position === 0)?.url ?? null;
  const coverSrc =
    cover === null ? recipe.thumbnailUrl : cover.change.kind === 'set' ? cover.preview : firstScreenshot;
  const canRemove = cover === null ? recipe.cover !== null : cover.change.kind === 'set';

  const pickPhoto = async (file: File) => {
    setPhotoError(null);
    setPreparingPhoto(true);
    try {
      const image = await shrinkImage(file);
      setCover({ change: { kind: 'set', image }, preview: URL.createObjectURL(image) });
    } catch (err) {
      if (!(err instanceof CoverImageError)) console.error(err);
      setPhotoError(UNUSABLE_PHOTO_MESSAGE);
    } finally {
      setPreparingPhoto(false);
    }
  };

  // Dropping a picked photo returns to the saved cover; otherwise this removes the saved one.
  const removePhoto = () => setCover(cover === null && recipe.cover !== null ? { change: { kind: 'remove' }, preview: null } : null);

  const save = async () => {
    const res = formToUpdate(form);
    if (!res.ok) {
      setErrors(res.errors);
      return;
    }
    setErrors({});
    // A cover-only change skips the recipe PUT; otherwise Save always sends it, as before.
    if (textDirty || cover === null) {
      try {
        await update.mutateAsync({ id: recipe.id, body: res.body });
      } catch {
        return; // shown by the alert below
      }
      setInitial(form);
    }
    if (cover) {
      try {
        await saveCover.mutateAsync({ id: recipe.id, change: cover.change });
      } catch {
        showToast(COVER_FAILED_MESSAGE);
        return;
      }
    }
    leave(true);
  };
  const saving = update.isPending || saveCover.isPending;

  const numericServings = /^\d+$/.test(form.servings.trim());
  const stepServings = (d: number) => set('servings', String(Math.max(1, Number(form.servings.trim()) + d)));

  return (
    <main className="mx-auto max-w-xl pb-[calc(env(safe-area-inset-bottom)+3rem)]">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-bg/95 px-4 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2 backdrop-blur">
        <button type="button" onClick={() => leave()} className="min-h-11 px-1 text-lg">
          Cancel
        </button>
        <h1 className="text-lg font-semibold">Edit recipe</h1>
        <button type="button" onClick={() => void save()} disabled={saving || preparingPhoto} className="min-h-11 px-1 text-lg font-semibold text-accent disabled:opacity-50">
          {saving ? 'Saving…' : 'Save'}
        </button>
      </header>

      <div className="space-y-5 px-5 pt-5">
        {(update.isError || errors.form || Object.keys(errors).length > 0) && (
          <div role="alert" className="rounded-2xl bg-warn-bg p-4 font-medium text-warn-ink">
            {update.isError ? errorMessage(update.error) : errors.form ?? 'Fix the highlighted fields.'}
          </div>
        )}

        <CoverField src={coverSrc} canRemove={canRemove} busy={preparingPhoto} onPick={(f) => void pickPhoto(f)} onRemove={removePhoto} />
        {photoError && (
          <p role="alert" className="-mt-3 text-sm font-medium text-danger">
            {photoError}
          </p>
        )}

        <Field id="title" label="Title">
          <input id="title" className={`${input} w-full`} value={form.title} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field id="description" label="Description">
          <textarea id="description" rows={3} className={`${input} w-full py-2`} value={form.description} onChange={(e) => set('description', e.target.value)} />
        </Field>

        <div>
          <span className={label}>Servings and time</span>
          <div className="flex min-h-12 items-center gap-2 rounded-xl border border-line bg-card px-3">
            <label htmlFor="servings" className="text-lg">
              Serves
            </label>
            <span className="flex-1" />
            {numericServings && (
              <button type="button" aria-label="Fewer servings" onClick={() => stepServings(-1)} className="grid size-10 place-items-center">
                <MinusIcon width={20} height={20} />
              </button>
            )}
            <input
              id="servings"
              aria-label="Servings"
              className={`min-h-10 bg-transparent text-lg outline-none ${numericServings ? 'w-10 text-center' : 'w-40 text-right'}`}
              value={form.servings}
              placeholder="e.g. 4"
              onChange={(e) => set('servings', e.target.value)}
            />
            {numericServings && (
              <button type="button" aria-label="More servings" onClick={() => stepServings(1)} className="grid size-10 place-items-center">
                <PlusIcon width={20} height={20} />
              </button>
            )}
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {(['prepMinutes', 'cookMinutes', 'totalMinutes'] as const).map((k) => {
              const name = { prepMinutes: 'Prep', cookMinutes: 'Cook', totalMinutes: 'Total' }[k];
              return (
                <div key={k} className="min-w-0">
                  <label htmlFor={k} className={label}>
                    {name}
                  </label>
                  <div className="relative">
                    <input
                      id={k}
                      inputMode="numeric"
                      aria-invalid={Boolean(errors[k])}
                      className={`${input} w-full pr-11`}
                      value={form[k]}
                      onChange={(e) => set(k, e.target.value)}
                    />
                    <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-muted">min</span>
                  </div>
                  {errors[k] && <p className="mt-1 text-sm text-danger">{errors[k]}</p>}
                </div>
              );
            })}
          </div>
        </div>

        <Field id="source" label="Source">
          <input id="source" className={`${input} w-full`} value={form.source} onChange={(e) => set('source', e.target.value)} />
        </Field>

        <section>
          <h2 className="mt-4 mb-3 text-2xl font-bold">Ingredients</h2>
          <div className="space-y-6">
            {form.groups.map((g, gi) => (
              <div key={g.key} className="space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Group name"
                    placeholder="Group name, e.g. For the sauce"
                    className={`${input} flex-1 font-semibold`}
                    value={g.name}
                    onChange={(e) => setGroup(gi, { name: e.target.value })}
                  />
                  <button
                    type="button"
                    aria-label="Remove group"
                    onClick={() => setForm((f) => ({ ...f, groups: f.groups.filter((_, i) => i !== gi) }))}
                    className="grid size-11 shrink-0 place-items-center text-muted"
                  >
                    <CloseIcon width={20} height={20} />
                  </button>
                </div>
                <SortableList items={g.ingredients} onChange={(ingredients) => setGroup(gi, { ingredients })}>
                  {(ing, ii, handle) => {
                    const qErr = errors[`groups.${gi}.ingredients.${ii}.quantity`];
                    return (
                      <div className="mb-3 rounded-2xl border border-line bg-card p-2">
                        <div className="flex items-center gap-1.5">
                          {handle}
                          <input
                            aria-label="Ingredient"
                            placeholder={ing.source && !ing.name ? ing.source.ingredient.original_text : 'Ingredient'}
                            className={`${input} flex-1`}
                            value={ing.name}
                            onChange={(e) => setIngredient(gi, ii, { name: e.target.value })}
                          />
                          <button
                            type="button"
                            aria-label={`Remove ${ing.name.trim() || 'ingredient'}`}
                            onClick={() => setGroup(gi, { ingredients: g.ingredients.filter((_, j) => j !== ii) })}
                            className="grid size-11 shrink-0 place-items-center text-muted"
                          >
                            <CloseIcon width={18} height={18} />
                          </button>
                        </div>
                        <div className="mt-2 ml-12 flex gap-2">
                          <input
                            aria-label="Quantity"
                            aria-invalid={Boolean(qErr)}
                            inputMode="decimal"
                            placeholder="Qty"
                            className={`${input} w-20 shrink-0 text-center`}
                            value={ing.quantity}
                            onChange={(e) => setIngredient(gi, ii, { quantity: e.target.value })}
                          />
                          <select
                            aria-label="Unit"
                            className={`${input} w-28 shrink-0 ${ing.unit ? '' : 'text-muted'}`}
                            value={ing.unit}
                            onChange={(e) => setIngredient(gi, ii, { unit: e.target.value as Unit | '' })}
                          >
                            <option value="">Unit</option>
                            {unitSchema.options.map((u) => (
                              <option key={u} value={u}>
                                {formatUnit(u, 1, null)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <input
                          aria-label="Preparation"
                          placeholder="Preparation, e.g. minced"
                          className="mt-1 ml-12 min-h-10 w-[calc(100%-3rem)] bg-transparent text-muted outline-none"
                          value={ing.preparation}
                          onChange={(e) => setIngredient(gi, ii, { preparation: e.target.value })}
                        />
                        {qErr && <p className="ml-12 text-sm text-danger">{qErr}</p>}
                      </div>
                    );
                  }}
                </SortableList>
                <button type="button" onClick={() => setGroup(gi, { ingredients: [...g.ingredients, emptyIngredient()] })} className={addBtn}>
                  <PlusIcon width={20} height={20} />
                  Add ingredient
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setForm((f) => ({ ...f, groups: [...f.groups, { key: newKey('grp'), name: '', ingredients: [emptyIngredient()] }] }))}
            className="mt-4 flex min-h-11 items-center gap-2 font-semibold text-accent"
          >
            <PlusIcon width={20} height={20} />
            Add group
          </button>
        </section>

        <section>
          <div className="mt-4 mb-3 flex items-baseline justify-between">
            <h2 className="text-2xl font-bold">Steps</h2>
            <span className="text-sm text-muted">Drag to reorder</span>
          </div>
          <SortableList items={form.steps} onChange={(steps) => set('steps', steps)}>
            {(step, i, handle) => (
              <div className="mb-3 flex items-start gap-1.5 rounded-2xl border border-line bg-card p-2">
                {handle}
                <span className="pt-3 font-bold text-muted">{i + 1}</span>
                <textarea
                  aria-label={`Step ${i + 1}`}
                  rows={3}
                  className="min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-lg outline-none [field-sizing:content]"
                  value={step.text}
                  onChange={(e) => set('steps', form.steps.map((s, j) => (j === i ? { ...s, text: e.target.value } : s)))}
                />
                <button
                  type="button"
                  aria-label={`Remove step ${i + 1}`}
                  onClick={() => set('steps', form.steps.filter((_, j) => j !== i))}
                  className="grid size-11 shrink-0 place-items-center text-muted"
                >
                  <CloseIcon width={18} height={18} />
                </button>
              </div>
            )}
          </SortableList>
          <button type="button" onClick={() => set('steps', [...form.steps, { key: newKey('step'), text: '' }])} className={addBtn}>
            <PlusIcon width={20} height={20} />
            Add step
          </button>
        </section>

        <section>
          <h2 className="mt-4 mb-3 text-2xl font-bold">Notes</h2>
          {form.notes.map((n, i) => (
            <div key={n.key} className="mb-3 flex items-start gap-1.5 rounded-2xl border border-line bg-card p-2">
              <textarea
                aria-label={`Note ${i + 1}`}
                rows={2}
                className="min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-lg outline-none [field-sizing:content]"
                value={n.text}
                onChange={(e) => set('notes', form.notes.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
              />
              <button
                type="button"
                aria-label={`Remove note ${i + 1}`}
                onClick={() => set('notes', form.notes.filter((_, j) => j !== i))}
                className="grid size-11 shrink-0 place-items-center text-muted"
              >
                <CloseIcon width={18} height={18} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => set('notes', [...form.notes, { key: newKey('note'), text: '' }])} className={addBtn}>
            <PlusIcon width={20} height={20} />
            Add note
          </button>
        </section>

        <div className="flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-4">
          <LockIcon className="text-muted" />
          <div className="flex-1">
            <span id="private-label" className="block font-semibold">
              Private
            </span>
            <span className="text-sm text-muted">Only you can see this recipe</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.private}
            aria-labelledby="private-label"
            onClick={() => set('private', !form.private)}
            className={`relative h-8 w-14 rounded-full transition-colors ${form.private ? 'bg-accent' : 'bg-line'}`}
          >
            <span className={`absolute top-1 size-6 rounded-full bg-white shadow transition-[left] ${form.private ? 'left-7' : 'left-1'}`} />
          </button>
        </div>

        <button type="button" onClick={() => setConfirmDelete(true)} className="min-h-12 font-semibold text-danger">
          Delete recipe
        </button>
      </div>

      {blocker.state === 'blocked' && (
        <ConfirmDialog
          title="Discard changes?"
          body="Your edits to this recipe haven't been saved."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          tone="danger"
          onCancel={() => blocker.reset()}
          onConfirm={() => blocker.proceed()}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Delete this recipe?"
          body={del.isError ? errorMessage(del.error) : 'The recipe is removed. Its screenshots stay in Uploads.'}
          confirmLabel="Delete"
          tone="danger"
          busy={del.isPending}
          onCancel={() => {
            del.reset();
            setConfirmDelete(false);
          }}
          onConfirm={() =>
            del.mutate(recipe.id, {
              onSuccess: () => {
                leaving.current = true;
                void navigate('/', { replace: true });
              },
            })
          }
        />
      )}
    </main>
  );
}

function Field({ id, label: text, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className={label}>
        {text}
      </label>
      {children}
    </div>
  );
}
