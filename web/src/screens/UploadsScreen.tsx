import { Link } from 'react-router';
import type { UploadView } from '../api/types';
import { ErrorState, errorMessage } from '../components/ErrorState';
import { AlertIcon, CheckIcon, ChevronRightIcon, PlusIcon, QuestionIcon, RetryIcon, Spinner } from '../components/Icons';
import { RemoteImage } from '../components/RemoteImage';
import { Skeleton } from '../components/Skeleton';
import { failureMessage } from '../format/failure';
import { relativeTime } from '../format/relative';
import { recipeTitle } from '../format/time';
import { useRecipe } from '../queries/recipes';
import { isActive, useRetryUpload, useUploads } from '../queries/uploads';
import { LoadMore } from './RecipesScreen';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function UploadsScreen() {
  const list = useUploads();
  const uploads = list.data?.pages.flatMap((p) => p.items) ?? [];
  const active = uploads.filter(isActive);
  const done = uploads.filter((u) => !isActive(u));
  const refetch = () => void list.refetch();
  // Many images can expire together: join one in-flight refetch instead of restarting it per image.
  const refreshImages = () => void list.refetch({ cancelRefetch: false });

  return (
    <main className="mx-auto max-w-xl px-5 pt-[calc(env(safe-area-inset-top)+1.5rem)]">
      <h1 className="text-4xl font-bold tracking-tight">Uploads</h1>
      <p className="mt-1 text-lg text-muted">Extraction runs in the background.</p>

      {list.isPending ? (
        <div className="mt-8 space-y-4" aria-label="Loading uploads">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={refetch} />
      ) : uploads.length === 0 ? (
        <div className="mt-16 flex flex-col items-start gap-3">
          <h2 className="text-2xl font-bold">No uploads yet</h2>
          <p className="text-muted">Screenshots you add show up here while they're turned into recipes.</p>
          <Link to="/add" className="mt-2 inline-flex min-h-12 items-center gap-2 rounded-xl bg-accent px-5 font-semibold text-accent-ink">
            <PlusIcon width={20} height={20} />
            Add a recipe
          </Link>
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <Group title="In progress">
              {active.map((u) => (
                <UploadRow key={u.id} upload={u} onImageExpired={refreshImages} />
              ))}
            </Group>
          )}
          {done.length > 0 && (
            <Group title="Recent">
              {done.map((u) => (
                <UploadRow key={u.id} upload={u} onImageExpired={refreshImages} />
              ))}
            </Group>
          )}
          <LoadMore
            enabled={list.hasNextPage && !list.isFetchingNextPage}
            loading={list.isFetchingNextPage}
            onVisible={() => void list.fetchNextPage()}
          />
        </>
      )}
    </main>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const id = `group-${title.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <section aria-labelledby={id} className="mt-8">
      <h2 id={id} className="text-sm font-semibold tracking-wider text-muted uppercase">
        {title}
      </h2>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

function UploadRow({ upload: u, onImageExpired }: { upload: UploadView; onImageExpired: () => void }) {
  const retry = useRetryUpload();
  const when = relativeTime(u.createdAt, Date.now());
  const shots = plural(u.screenshots.length, 'screenshot');
  const first = [...u.screenshots].sort((a, b) => a.position - b.position)[0];

  const retryButton = (
    <button
      type="button"
      disabled={retry.isPending}
      onClick={() => retry.mutate(u.id)}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-4 font-semibold disabled:opacity-60"
    >
      <RetryIcon width={20} height={20} />
      Retry
    </button>
  );

  let status: React.ReactNode;
  let body: React.ReactNode = null;
  switch (u.status) {
    case 'pending':
    case 'processing':
      status = (
        <>
          <Spinner className="size-4" />
          Extracting recipe…
        </>
      );
      body = (
        <>
          <p className="text-muted">{`${shots} · ${when} · usually under a minute`}</p>
          <div role="progressbar" aria-label="Extracting" className="mt-3 h-1 overflow-hidden rounded-full bg-surface">
            <div className="h-full w-1/3 animate-[indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-accent motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40" />
          </div>
        </>
      );
      break;
    case 'succeeded':
      status = (
        <>
          <CheckIcon width={20} height={20} className="text-ok" />
          {u.recipeIds.length > 0 ? `Done · ${plural(u.recipeIds.length, 'recipe')}` : 'Done'}
        </>
      );
      body = (
        <>
          <p className="text-muted">{`${shots} · ${when}`}</p>
          {u.recipeIds.length > 0 && (
            <ul className="mt-2 divide-y divide-line border-t border-line">
              {u.recipeIds.map((id) => (
                <RecipeLink key={id} id={id} />
              ))}
            </ul>
          )}
        </>
      );
      break;
    case 'no_recipe':
      status = (
        <>
          <QuestionIcon width={20} height={20} className="text-warn-ink" />
          No recipe found
        </>
      );
      body = (
        <>
          <p className="text-muted">{`${shots} · ${when}`}</p>
          {u.noRecipeReason && <p className="mt-3 rounded-2xl bg-surface p-4">{u.noRecipeReason}</p>}
          <div className="mt-3">{retryButton}</div>
        </>
      );
      break;
    case 'failed':
      status = (
        <>
          <AlertIcon width={20} height={20} className="text-danger" />
          Failed
        </>
      );
      body = (
        <>
          <p className="text-muted">{`${failureMessage(u.failureCode)} · ${when}`}</p>
          <div className="mt-3">{retryButton}</div>
        </>
      );
      break;
  }

  return (
    <li className="flex gap-4 py-5">
      <div className="relative h-24 w-[4.5rem] shrink-0">
        {u.screenshots.length > 1 && <div className="absolute inset-0 translate-x-1.5 -translate-y-1.5 rounded-xl border border-line bg-surface" />}
        <RemoteImage src={first?.url ?? null} alt="" onExpired={onImageExpired} className="relative h-24 w-[4.5rem] rounded-xl border border-line" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 className="flex items-center gap-2 text-lg font-bold">{status}</h3>
        {body}
        {retry.isError && <p className="mt-2 text-danger">{errorMessage(retry.error)}</p>}
      </div>
    </li>
  );
}

function RecipeLink({ id }: { id: string }) {
  const { data } = useRecipe(id);
  const t = recipeTitle(data ? data.title : null);
  return (
    <li>
      <Link to={`/recipes/${id}`} className="flex min-h-12 items-center justify-between gap-2 py-2 text-lg">
        <span className={!data ? 'text-muted' : t.untitled ? 'text-muted italic' : ''}>{data ? t.text : 'Loading…'}</span>
        <ChevronRightIcon className="shrink-0 text-muted" />
      </Link>
    </li>
  );
}
