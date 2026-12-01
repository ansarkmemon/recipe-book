import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { PlusIcon, SearchIcon, Spinner } from '../components/Icons';
import { RecipeCard } from '../components/RecipeCard';
import { Skeleton } from '../components/Skeleton';
import { useRecipeList } from '../queries/recipes';
import { useActiveUploadCount } from '../queries/uploads';
import { SearchView } from './SearchView';

export function RecipesScreen() {
  const [params] = useSearchParams();
  return params.has('q') ? <SearchView /> : <RecipeList />;
}

function RecipeList() {
  const [, setParams] = useSearchParams();
  const list = useRecipeList('');
  const activeUploads = useActiveUploadCount();
  const recipes = list.data?.pages.flatMap((p) => p.items) ?? [];
  const [hero, ...rest] = recipes;
  const refetch = () => void list.refetch();
  // Many images can expire together: join one in-flight refetch instead of restarting it per image.
  const refreshImages = () => void list.refetch({ cancelRefetch: false });

  return (
    <main className="mx-auto max-w-xl px-5 pt-[calc(env(safe-area-inset-top)+1.5rem)]">
      <h1 className="text-4xl font-bold tracking-tight">Recipes</h1>

      <button
        type="button"
        onClick={() => setParams({ q: '' })}
        className="mt-4 flex min-h-12 w-full items-center gap-3 rounded-2xl bg-surface px-4 text-left text-muted"
      >
        <SearchIcon />
        Search by ingredient or title
      </button>

      {activeUploads > 0 && (
        <div className="mt-4 flex items-center gap-3 border-b border-line py-3">
          <Spinner />
          <span className="flex-1">
            Extracting {activeUploads} {activeUploads === 1 ? 'upload' : 'uploads'}…
          </span>
          <Link to="/uploads" className="font-semibold text-accent">
            View
          </Link>
        </div>
      )}

      {list.isPending ? (
        <div className="mt-8 space-y-4" aria-label="Loading recipes">
          <Skeleton className="aspect-[16/10] w-full" />
          <div className="grid grid-cols-2 gap-4">
            <Skeleton className="aspect-square" />
            <Skeleton className="aspect-square" />
          </div>
        </div>
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={refetch} />
      ) : recipes.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          <h2 className="mt-8 mb-3 text-sm font-semibold tracking-wider text-muted uppercase">Recently added</h2>
          {hero && <RecipeCard recipe={hero} variant="hero" onImageExpired={refreshImages} />}
          {rest.length > 0 && (
            <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-6">
              {rest.map((r) => (
                <RecipeCard key={r.id} recipe={r} variant="tile" onImageExpired={refreshImages} />
              ))}
            </div>
          )}
          <LoadMore
            enabled={list.hasNextPage && !list.isFetchingNextPage}
            loading={list.isFetchingNextPage}
            onVisible={() => void list.fetchNextPage()}
          />
        </>
      )}

      <Link
        to="/add"
        aria-label="Add recipe"
        className="fixed right-5 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-10 grid size-16 place-items-center rounded-full bg-accent text-accent-ink shadow-lg"
      >
        <PlusIcon width={30} height={30} />
      </Link>
    </main>
  );
}

function EmptyState() {
  return (
    <div className="mt-16 flex flex-col items-start gap-3">
      <h2 className="text-2xl font-bold">No recipes yet</h2>
      <p className="text-muted">Screenshot a recipe you like, then add it here. Extraction runs in the background.</p>
      <Link to="/add" className="mt-2 inline-flex min-h-12 items-center rounded-xl bg-accent px-5 font-semibold text-accent-ink">
        Add a recipe
      </Link>
    </div>
  );
}

export function LoadMore({ enabled, loading, onVisible }: { enabled: boolean; loading: boolean; onVisible: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onVisible);
  cb.current = onVisible;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) cb.current();
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);

  return (
    <div ref={ref} data-testid="load-more" className="flex justify-center py-8">
      {loading && <Spinner />}
    </div>
  );
}
