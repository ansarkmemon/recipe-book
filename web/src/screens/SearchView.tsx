import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { RecipeSummary } from '../api/types';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ErrorState, errorMessage } from '../components/ErrorState';
import { CloseIcon, HistoryIcon, PencilIcon, PlusIcon, SearchIcon, SearchOffIcon, TrashIcon } from '../components/Icons';
import { RecipeCard } from '../components/RecipeCard';
import { Skeleton } from '../components/Skeleton';
import { SwipeRow } from '../components/SwipeRow';
import { recipeTitle } from '../format/time';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { useDeleteRecipe, useRecipeList } from '../queries/recipes';
import { highlightParts } from '../search/highlight';
import { loadRecent, pushRecent } from '../search/recent';
import { LoadMore } from './RecipesScreen';

export const SEARCH_DEBOUNCE_MS = 300;

const storage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

export function SearchView() {
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const q = useDebouncedValue(text, SEARCH_DEBOUNCE_MS).trim();
  const [recent, setRecent] = useState<string[]>(() => {
    const s = storage();
    return s ? loadRecent(s) : [];
  });
  const [confirm, setConfirm] = useState<RecipeSummary | null>(null);
  const del = useDeleteRecipe();
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep ?q= in the URL so back/forward and reloads keep the search.
  useEffect(() => {
    if ((params.get('q') ?? '') !== q) setParams({ q }, { replace: true });
  }, [q, params, setParams]);

  const list = useRecipeList(q);
  const results = list.data?.pages.flatMap((p) => p.items) ?? [];

  const remember = (query: string) => {
    const s = storage();
    if (s && query.trim()) setRecent(pushRecent(s, query));
  };

  const runRecent = (query: string) => {
    setText(query);
    remember(query);
  };

  return (
    <main className="mx-auto max-w-xl px-5 pt-[calc(env(safe-area-inset-top)+1rem)]">
      <form
        role="search"
        className="flex items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          remember(text);
          inputRef.current?.blur();
        }}
      >
        <label className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-2xl border border-accent bg-card px-4">
          <SearchIcon className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            aria-label="Search recipes"
            placeholder="Search by ingredient or title"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-lg outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <button type="button" aria-label="Clear text" onClick={() => setText('')} className="-mr-2 p-2 text-muted">
              <CloseIcon width={20} height={20} />
            </button>
          )}
        </label>
        <button type="button" onClick={() => setParams({})} className="min-h-12 shrink-0 px-1 text-lg">
          Cancel
        </button>
      </form>

      {!q ? (
        <RecentSearches recent={recent} onPick={runRecent} />
      ) : list.isPending ? (
        <div className="mt-6 space-y-4" aria-label="Searching">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : results.length === 0 ? (
        <>
          <NoResults q={q} onClear={() => setText('')} />
          <RecentSearches recent={recent} onPick={runRecent} />
        </>
      ) : (
        <>
          <ul className="mt-4 divide-y divide-line">
            {results.map((r) => (
              <li key={r.id} onClick={() => remember(q)}>
                <SwipeRow
                  actions={[
                    { label: 'Edit', icon: <PencilIcon />, tone: 'neutral', to: `/recipes/${r.id}/edit` },
                    { label: 'Delete', icon: <TrashIcon />, tone: 'danger', onPress: () => setConfirm(r) },
                  ]}
                >
                  <RecipeCard
                    recipe={r}
                    variant="row"
                    onImageExpired={() => void list.refetch({ cancelRefetch: false })}
                    title={r.title ? <Highlighted text={r.title} q={q} /> : undefined}
                  />
                </SwipeRow>
              </li>
            ))}
          </ul>
          <LoadMore
            enabled={list.hasNextPage && !list.isFetchingNextPage}
            loading={list.isFetchingNextPage}
            onVisible={() => void list.fetchNextPage()}
          />
        </>
      )}

      {confirm && (
        <ConfirmDialog
          title={`Delete “${recipeTitle(confirm.title).text}”?`}
          body={del.isError ? errorMessage(del.error) : 'The recipe is removed. Its screenshots stay in Uploads.'}
          confirmLabel="Delete"
          tone="danger"
          busy={del.isPending}
          onCancel={() => {
            del.reset();
            setConfirm(null);
          }}
          onConfirm={() => del.mutate(confirm.id, { onSuccess: () => setConfirm(null) })}
        />
      )}
    </main>
  );
}

function Highlighted({ text, q }: { text: string; q: string }) {
  return (
    <>
      {highlightParts(text, q).map((p, i) =>
        p.match ? (
          <mark key={i} className="rounded bg-accent-soft px-0.5 text-inherit">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

function NoResults({ q, onClear }: { q: string; onClear: () => void }) {
  return (
    <div className="mt-12">
      <div className="grid size-16 place-items-center rounded-2xl bg-surface text-muted">
        <SearchOffIcon width={28} height={28} />
      </div>
      <h2 className="mt-6 text-2xl font-bold">No recipes match “{q}”</h2>
      <p className="mt-2 text-muted">
        Search looks through titles and ingredient lists. Try a single ingredient, or check the spelling.
      </p>
      <div className="mt-6 flex gap-3">
        <Link to="/add" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-accent px-5 font-semibold text-accent-ink">
          <PlusIcon width={20} height={20} />
          Add a recipe
        </Link>
        <button type="button" onClick={onClear} className="min-h-12 rounded-xl border border-line bg-card px-5 font-semibold">
          Clear search
        </button>
      </div>
    </div>
  );
}

function RecentSearches({ recent, onPick }: { recent: string[]; onPick: (q: string) => void }) {
  if (recent.length === 0) return null;
  return (
    <section className="mt-10">
      <h2 className="text-sm font-semibold tracking-wider text-muted uppercase">Recent searches</h2>
      <ul className="mt-2 divide-y divide-line">
        {recent.map((r) => (
          <li key={r}>
            <button type="button" onClick={() => onPick(r)} className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-lg">
              <HistoryIcon className="shrink-0 text-muted" />
              {r}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
