import { act, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { RecipesScreen } from '../src/screens/RecipesScreen';
import { jsonResponse, mockFetch, summary, upload, withQueryClient } from './utils';

let observers: { cb: IntersectionObserverCallback; el: Element | null }[] = [];
beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private entry: { cb: IntersectionObserverCallback; el: Element | null };
      constructor(cb: IntersectionObserverCallback) {
        this.entry = { cb, el: null };
        observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.el = el;
      }
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

function setup(opts: { pages?: ReturnType<typeof summary>[][]; uploads?: ReturnType<typeof upload>[]; fail?: boolean } = {}) {
  const pages = opts.pages ?? [[summary()]];
  const f = mockFetch((url) => {
    if (url.startsWith('/v1/uploads')) return jsonResponse({ items: opts.uploads ?? [], nextCursor: null });
    if (opts.fail) throw new TypeError('Load failed');
    const cursor = new URL(url, 'http://x').searchParams.get('cursor');
    const i = cursor ? Number(cursor) : 0;
    return jsonResponse({ items: pages[i], nextCursor: i + 1 < pages.length ? String(i + 1) : null });
  });
  const Wrapper = withQueryClient();
  render(
    <Wrapper>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<RecipesScreen />} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
  return f;
}

test('first recipe renders as hero, rest as two-column tiles', async () => {
  setup({ pages: [[summary({ id: 'a', title: 'Hero dish' }), summary({ id: 'b', title: 'Tile one' }), summary({ id: 'c', title: 'Tile two' })]] });
  const hero = await screen.findByTestId('recipe-hero');
  expect(within(hero).getByText('Hero dish')).toBeInTheDocument();
  expect(within(hero).getByText('35 min')).toBeInTheDocument();
  expect(within(hero).getByText('Serves 4 · @weeknightkitchen')).toBeInTheDocument();
  const tiles = screen.getAllByTestId('recipe-tile');
  expect(tiles.map((t) => within(t).getByRole('heading').textContent)).toEqual(['Tile one', 'Tile two']);
  expect(screen.getByRole('link', { name: /Hero dish/ })).toHaveAttribute('href', '/recipes/a');
});

test('null title renders "Untitled recipe" in italics; null times and servings are omitted', async () => {
  setup({ pages: [[summary({ title: null, totalMinutes: null, servings: null, source: null })]] });
  const title = await screen.findByText('Untitled recipe');
  expect(title).toHaveClass('italic');
  expect(screen.queryByText(/min/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Serves/)).not.toBeInTheDocument();
});

test('null thumbnailUrl renders the placeholder', async () => {
  setup({ pages: [[summary({ thumbnailUrl: null })]] });
  await screen.findByTestId('recipe-hero');
  expect(screen.getByTestId('image-placeholder')).toBeInTheDocument();
});

test('shows "Extracting 2 uploads…" row linking to /uploads when uploads are active', async () => {
  setup({ uploads: [upload({ id: 'u1', status: 'pending' }), upload({ id: 'u2', status: 'processing' }), upload({ id: 'u3' })] });
  expect(await screen.findByText('Extracting 2 uploads…')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View' })).toHaveAttribute('href', '/uploads');
});

test('one active upload uses the singular', async () => {
  setup({ uploads: [upload({ status: 'processing' })] });
  expect(await screen.findByText('Extracting 1 upload…')).toBeInTheDocument();
});

test('loads the next page when the sentinel scrolls into view', async () => {
  const f = setup({ pages: [[summary({ id: 'a', title: 'First' })], [summary({ id: 'b', title: 'Second' })]] });
  await screen.findByText('First');
  const sentinel = screen.getByTestId('load-more');
  const obs = observers.find((o) => o.el === sentinel)!;
  await act(async () => obs.cb([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
  expect(await screen.findByText('Second')).toBeInTheDocument();
  expect(f.mock.calls.some(([u]) => String(u).includes('cursor=1'))).toBe(true);
});

test('empty collection shows "Add a recipe" linking to /add', async () => {
  setup({ pages: [[]] });
  const link = await screen.findByRole('link', { name: 'Add a recipe' });
  expect(link).toHaveAttribute('href', '/add');
});

test('network error shows the Tailscale message with Retry', async () => {
  setup({ fail: true });
  expect(await screen.findByText("Can't reach your recipe book. Is Tailscale on?")).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});

test('floating add button links to /add', async () => {
  setup();
  await screen.findByTestId('recipe-hero');
  expect(screen.getByRole('link', { name: 'Add recipe' })).toHaveAttribute('href', '/add');
});
