import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import type { RecipeDetail } from '../api/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorState, errorMessage } from '../components/ErrorState';
import { AlertIcon, BackIcon, ChevronRightIcon, ImageIcon, LinkIcon, MoreIcon, PencilIcon, TrashIcon } from '../components/Icons';
import { IngredientList } from '../components/IngredientList';
import { RemoteImage } from '../components/RemoteImage';
import { ScreenshotViewer } from '../components/ScreenshotViewer';
import { Skeleton } from '../components/Skeleton';
import { StepList } from '../components/StepList';
import { formatMinutes, recipeTitle } from '../format/time';
import { useCookingProgress } from '../cooking/useCookingProgress';
import { useWakeLock } from '../cooking/useWakeLock';
import { useDeleteRecipe, useRecipe } from '../queries/recipes';

const fullDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function RecipeScreen() {
  const { id = '' } = useParams();
  const recipe = useRecipe(id);

  if (recipe.isPending) {
    return (
      <div aria-label="Loading recipe">
        <Skeleton className="aspect-[4/3] w-full rounded-none" />
        <div className="space-y-3 px-5 pt-6">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-24" />
        </div>
      </div>
    );
  }
  if (recipe.isError) {
    if (recipe.error instanceof ApiError && recipe.error.status === 404) {
      return (
        <main className="px-5 pt-[calc(env(safe-area-inset-top)+3rem)]">
          <h1 className="text-2xl font-bold">Recipe not found</h1>
          <p className="mt-2 text-muted">It may have been deleted.</p>
          <Link to="/" className="mt-6 inline-flex min-h-12 items-center rounded-xl bg-accent px-5 font-semibold text-accent-ink">
            Back to recipes
          </Link>
        </main>
      );
    }
    return (
      <main className="pt-[env(safe-area-inset-top)]">
        <ErrorState error={recipe.error} onRetry={() => void recipe.refetch()} />
      </main>
    );
  }
  return <CookingView recipe={recipe.data} onImageExpired={() => void recipe.refetch({ cancelRefetch: false })} />;
}

/** The recipe page is always in cooking mode: screen stays on, steps and ingredients track progress. */
function CookingView({ recipe, onImageExpired }: { recipe: RecipeDetail; onImageExpired: () => void }) {
  useWakeLock(true);
  const cooking = useCookingProgress(recipe.id, recipe.steps);
  const { currentStep } = cooking;
  const last = currentStep !== null && currentStep === recipe.steps.length - 1;

  // On open with restored progress, bring the current step into view.
  const restored = useRef(currentStep);
  useEffect(() => {
    if (restored.current === null) return;
    document.querySelector(`[data-step="${restored.current}"]`)?.scrollIntoView?.({ block: 'center' });
  }, []);

  return (
    <RecipeView
      recipe={recipe}
      onImageExpired={onImageExpired}
      ingredients={<IngredientList groups={recipe.ingredientGroups} crossedOff={cooking.crossedOff} onToggle={cooking.toggle} />}
      steps={<StepList steps={recipe.steps} currentStep={currentStep} onSelect={cooking.select} />}
      stepsAction={
        cooking.hasProgress ? (
          <button type="button" onClick={cooking.reset} className="min-h-11 px-2 font-semibold text-accent">
            Reset
          </button>
        ) : null
      }
      footer={
        currentStep !== null ? (
          <>
            <div className="h-24" aria-hidden="true" />
            <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.5rem)] z-10 px-5 pb-3">
              <button
                type="button"
                onClick={() => {
                  cooking.next();
                  if (!last) {
                    document.querySelector(`[data-step="${currentStep + 1}"]`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
                  }
                }}
                className="mx-auto block min-h-14 w-full max-w-xl rounded-2xl bg-accent text-lg font-semibold text-accent-ink shadow-lg"
              >
                {last ? 'Done' : 'Next step'}
              </button>
            </div>
          </>
        ) : null
      }
    />
  );
}

interface ViewProps {
  recipe: RecipeDetail;
  onImageExpired: () => void;
  /** Cooking-mode slots (Task 10). */
  ingredients?: ReactNode;
  steps?: ReactNode;
  stepsAction?: ReactNode;
  footer?: ReactNode;
}

export function RecipeView({ recipe: r, onImageExpired, ingredients, steps, stepsAction, footer }: ViewProps) {
  const navigate = useNavigate();
  const del = useDeleteRecipe();
  const [viewer, setViewer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const t = recipeTitle(r.title);
  const shots = [...r.screenshots].sort((a, b) => a.position - b.position);

  const allStats: [string, string | null][] = [
    ['Prep', formatMinutes(r.prepMinutes)],
    ['Cook', formatMinutes(r.cookMinutes)],
    ['Total', formatMinutes(r.totalMinutes)],
    ['Serves', r.servings?.trim() || null],
  ];
  const stats = allStats.filter((s): s is [string, string] => s[1] !== null);

  const roundBtn = 'grid size-11 place-items-center rounded-full bg-card/90 text-ink shadow backdrop-blur';

  return (
    <article className="pb-8">
      <header className="relative">
        <RemoteImage
          src={r.thumbnailUrl}
          alt=""
          onExpired={onImageExpired}
          // Screenshots read best from the top; a cover photo is framed around its centre.
          className={`aspect-[4/3] max-h-[45vh] w-full ${r.cover ? '' : 'object-top'}`}
        />
        <div className="absolute inset-x-0 top-0 flex justify-between px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
          <button type="button" aria-label="Back" onClick={() => (window.history.length > 1 ? void navigate(-1) : void navigate('/'))} className={roundBtn}>
            <BackIcon />
          </button>
          <div className="relative flex gap-2">
            <Link to={`/recipes/${r.id}/edit`} aria-label="Edit recipe" className={roundBtn}>
              <PencilIcon width={20} height={20} />
            </Link>
            <button type="button" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={roundBtn}>
              <MoreIcon />
            </button>
            {menu && (
              <div role="menu" className="absolute top-12 right-0 z-20 w-48 overflow-hidden rounded-2xl border border-line bg-card shadow-xl">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    setConfirm(true);
                  }}
                  className="flex min-h-12 w-full items-center gap-3 px-4 font-semibold text-danger"
                >
                  <TrashIcon width={20} height={20} />
                  Delete recipe
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="relative -mt-6 mx-auto max-w-xl rounded-t-3xl bg-bg px-5 pt-5">
        <div className="flex items-center justify-between gap-3 text-sm text-muted">
          {r.source ? (
            <span className="flex min-w-0 items-center gap-1.5">
              <LinkIcon width={16} height={16} className="shrink-0" />
              <span className="truncate">{r.source}</span>
            </span>
          ) : (
            <span />
          )}
          {r.edited && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line px-2.5 py-0.5 text-xs font-medium">
              <PencilIcon width={12} height={12} />
              Edited
            </span>
          )}
        </div>

        <h1 className={`mt-2 text-3xl leading-tight font-bold tracking-tight ${t.untitled ? 'text-muted italic' : ''}`}>{t.text}</h1>
        {r.description && <p className="mt-3 text-lg leading-relaxed text-muted">{r.description}</p>}

        <ul aria-label="Recipe details" className="mt-5 flex gap-6 border-y border-line py-4">
          {stats.map(([label, value]) => (
            <li key={label}>
              <span className="block text-xs text-muted">{label}</span>
              <span className="block text-lg font-semibold">{value}</span>
            </li>
          ))}
        </ul>

        {r.warnings.length > 0 && (
          <div role="note" className="mt-5 flex gap-3 rounded-2xl bg-warn-bg p-4 text-warn-ink">
            <AlertIcon width={20} height={20} className="mt-0.5 shrink-0" />
            <div>
              {r.warnings.map((w) => (
                <p key={w} className="font-semibold">
                  {w}
                </p>
              ))}
              {shots.length > 0 && (
                <button type="button" onClick={() => setViewer(true)} className="mt-1 underline">
                  Check the original
                </button>
              )}
            </div>
          </div>
        )}

        {r.ingredientGroups.some((g) => g.ingredients.length > 0) && (
          <section className="mt-8">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-2xl font-bold">Ingredients</h2>
              {r.servings?.trim() && <span className="text-muted">for {r.servings.trim()}</span>}
            </div>
            {ingredients ?? <IngredientList groups={r.ingredientGroups} />}
          </section>
        )}

        {r.steps.length > 0 && (
          <section className="mt-8">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-2xl font-bold">Steps</h2>
              {stepsAction}
            </div>
            {steps ?? <StepList steps={r.steps} />}
          </section>
        )}

        {r.notes.length > 0 && (
          <section className="mt-8">
            <h2 className="mb-3 text-2xl font-bold">Notes</h2>
            <div className="space-y-3 rounded-2xl bg-surface p-4 text-lg leading-relaxed">
              {r.notes.map((n, i) => (
                <p key={i}>{n}</p>
              ))}
            </div>
          </section>
        )}

        {shots.length > 0 && (
          <button
            type="button"
            onClick={() => setViewer(true)}
            aria-label={`View original screenshots ${shots.length}`}
            className="mt-8 flex min-h-14 w-full items-center gap-3 border-y border-line text-lg font-semibold"
          >
            <ImageIcon className="text-muted" />
            <span className="flex-1 text-left">View original screenshots</span>
            <span className="text-muted">{shots.length}</span>
            <ChevronRightIcon className="text-muted" />
          </button>
        )}

        <p className="mt-6 text-sm text-muted">
          {r.edited ? `Added ${fullDate(r.createdAt)} · Edited ${fullDate(r.updatedAt)}` : `Added ${fullDate(r.createdAt)}`}
        </p>
      </div>

      {footer}

      {viewer && <ScreenshotViewer screenshots={shots} onClose={() => setViewer(false)} onExpired={onImageExpired} />}

      {confirm && (
        <ConfirmDialog
          title={`Delete “${t.text}”?`}
          body={del.isError ? errorMessage(del.error) : 'The recipe is removed. Its screenshots stay in Uploads.'}
          confirmLabel="Delete"
          tone="danger"
          busy={del.isPending}
          onCancel={() => {
            del.reset();
            setConfirm(false);
          }}
          onConfirm={() => del.mutate(r.id, { onSuccess: () => void navigate('/', { replace: true }) })}
        />
      )}
    </article>
  );
}
