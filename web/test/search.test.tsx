import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { RecipesScreen } from '../src/screens/RecipesScreen';
import { highlightParts } from '../src/search/highlight';
import { loadRecent, pushRecent } from '../src/search/recent';
import { jsonResponse, mockFetch, summary, withQueryClient } from './utils';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const m = new Map(Object.entries(initial));
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

test('pushRecent dedupes case-insensitively, keeps 5 newest', () => {
  const s = memoryStorage();
  for (const q of ['miso', 'peanut noodles', 'Chicken', 'a', 'b', 'c']) pushRecent(s, q);
  expect(pushRecent(s, '  chicken ')).toEqual(['chicken', 'c', 'b', 'a', 'peanut noodles']);
  expect(loadRecent(s)).toEqual(['chicken', 'c', 'b', 'a', 'peanut noodles']);
});

test('pushRecent ignores blank queries', () => {
  const s = memoryStorage();
  expect(pushRecent(s, '   ')).toEqual([]);
});

test('loadRecent returns [] when storage throws or holds junk', () => {
  const throwing = { ...memoryStorage(), getItem: () => { throw new Error('denied'); } } as Storage;
  expect(loadRecent(throwing)).toEqual([]);
  expect(loadRecent(memoryStorage({ recentSearches: '{bad' }))).toEqual([]);
  expect(loadRecent(memoryStorage({ recentSearches: '[1,"miso"]' }))).toEqual(['miso']);
});

test('highlightParts marks each query word, escapes regex chars', () => {
  expect(highlightParts('Garlic Butter Chicken', 'chicken garlic')).toEqual([
    { text: 'Garlic', match: true },
    { text: ' Butter ', match: false },
    { text: 'Chicken', match: true },
  ]);
  expect(highlightParts('Mac (and) cheese', '(')).toEqual([
    { text: 'Mac ', match: false },
    { text: '(', match: true },
    { text: 'and) cheese', match: false },
  ]);
  expect(highlightParts('Dal', '  ')).toEqual([{ text: 'Dal', match: false }]);
});

let lastSearch = '';
function LocationProbe() {
  lastSearch = useLocation().search;
  return null;
}

function setup(results: (q: string) => ReturnType<typeof summary>[] = () => [summary()], recent: string[] = []) {
  localStorage.clear();
  if (recent.length) localStorage.setItem('recentSearches', JSON.stringify(recent));
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} });
  const f = mockFetch((url, init) => {
    if (url.startsWith('/v1/uploads')) return jsonResponse({ items: [], nextCursor: null });
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    const q = new URL(url, 'http://x').searchParams.get('q') ?? '';
    return jsonResponse({ items: results(q), nextCursor: null });
  });
  const Wrapper = withQueryClient();
  render(
    <Wrapper>
      <MemoryRouter initialEntries={['/?q=']}>
        <Routes>
          <Route path="/" element={<><RecipesScreen /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
  return f;
}

const recipeCalls = (f: ReturnType<typeof mockFetch>) =>
  f.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith('/v1/recipes') && u.includes('q='));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('typing debounces 300ms before querying', async () => {
  const f = setup();
  vi.useFakeTimers(); // manual clock: real time passing under load must not fire the debounce
  const input = screen.getByRole('searchbox', { name: 'Search recipes' });
  fireEvent.change(input, { target: { value: 'chi' } });
  await act(() => vi.advanceTimersByTimeAsync(100));
  fireEvent.change(input, { target: { value: 'chicken' } });
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(recipeCalls(f)).toEqual([]);
  await act(() => vi.advanceTimersByTimeAsync(1));
  await act(() => vi.advanceTimersByTimeAsync(50)); // let the query resolve on the fake clock
  expect(screen.getByTestId('recipe-row')).toBeInTheDocument();
  expect(recipeCalls(f)).toEqual(['/v1/recipes?q=chicken&limit=20']);
  expect(lastSearch).toBe('?q=chicken');
});

test('result titles highlight the matched words', async () => {
  setup(() => [summary({ title: 'Garlic Butter Chicken Thighs' })]);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'garlic' } });
  const row = await screen.findByTestId('recipe-row');
  expect(within(row).getByText('Garlic').tagName).toBe('MARK');
});

test('a submitted search is added to recent searches', async () => {
  setup();
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'miso' } });
  fireEvent.submit(input.closest('form')!);
  expect(loadRecent(localStorage)).toEqual(['miso']);
});

test('no results shows the "No recipes match" state with recent searches; tapping one searches it', async () => {
  const f = setup((q) => (q === 'chicken garlic' ? [summary()] : []), ['chicken garlic', 'miso']);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pavlova' } });
  expect(await screen.findByText('No recipes match “pavlova”')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Add a recipe' })).toHaveAttribute('href', '/add');

  fireEvent.click(screen.getByRole('button', { name: 'chicken garlic' }));
  expect(screen.getByRole('searchbox')).toHaveValue('chicken garlic');
  await screen.findByTestId('recipe-row');
  expect(recipeCalls(f)).toContain('/v1/recipes?q=chicken+garlic&limit=20');
});

test('Clear search empties the field', async () => {
  setup(() => []);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pavlova' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Clear search' }));
  expect(screen.getByRole('searchbox')).toHaveValue('');
});

test('Cancel clears q and returns to the list', async () => {
  setup();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(lastSearch).toBe('');
  expect(await screen.findByRole('heading', { name: 'Recipes' })).toBeInTheDocument();
});

test('swipe Delete asks to confirm, then deletes and removes the row', async () => {
  let gone = false;
  const f = setup(() => (gone ? [] : [summary({ id: 'r9', title: 'Dal tadka' })]));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'dal' } });
  const row = await screen.findByTestId('swipe-row');
  fireEvent.click(within(row).getByRole('button', { name: 'Delete' }));
  const dialog = screen.getByRole('alertdialog');
  expect(within(dialog).getByText('Delete “Dal tadka”?')).toBeInTheDocument();
  gone = true;
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  await screen.findByText('No recipes match “dal”');
  expect(f.mock.calls.some(([u, i]) => String(u) === '/v1/recipes/r9' && i?.method === 'DELETE')).toBe(true);
});

test('swipe Edit links to the edit screen', async () => {
  setup(() => [summary({ id: 'r9' })]);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'x' } });
  const row = await screen.findByTestId('swipe-row');
  expect(within(row).getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/recipes/r9/edit');
});
