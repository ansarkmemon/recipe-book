import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { UploadsScreen } from '../src/screens/UploadsScreen';
import { detail, jsonResponse, mockFetch, upload, withQueryClient } from './utils';

beforeEach(() => vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} }));
afterEach(() => vi.unstubAllGlobals());

type U = ReturnType<typeof upload>;

function setup(pages: U[][], opts: { afterRetry?: U[] } = {}) {
  let retried = false;
  const f = mockFetch((url, init) => {
    if (url.endsWith('/retry') && init?.method === 'POST') {
      retried = true;
      return jsonResponse(upload({ status: 'pending' }), 202);
    }
    if (url.startsWith('/v1/recipes/')) {
      const id = url.split('/').pop()!;
      return jsonResponse(detail({ id, title: id === 'r-null' ? null : `Recipe ${id}` }));
    }
    const cursor = new URL(url, 'http://x').searchParams.get('cursor');
    const i = cursor ? Number(cursor) : 0;
    const items = retried && opts.afterRetry ? opts.afterRetry : pages[i]!;
    return jsonResponse({ items, nextCursor: i + 1 < pages.length ? String(i + 1) : null });
  });
  const Wrapper = withQueryClient();
  render(
    <Wrapper>
      <MemoryRouter>
        <UploadsScreen />
      </MemoryRouter>
    </Wrapper>,
  );
  return f;
}

const recent = new Date(Date.now() - 4 * 60_000).toISOString();

test('groups pending/processing under In progress, the rest under Recent', async () => {
  setup([[upload({ id: 'a', status: 'processing' }), upload({ id: 'b', status: 'pending' }), upload({ id: 'c', status: 'failed' })]]);
  const inProgress = await screen.findByRole('region', { name: 'In progress' });
  expect(within(inProgress).getAllByText('Extracting recipe…')).toHaveLength(2);
  const rest = screen.getByRole('region', { name: 'Recent' });
  expect(within(rest).getByText('Failed')).toBeInTheDocument();
});

test('in-progress rows show screenshot count and an indeterminate progress bar', async () => {
  setup([[upload({ status: 'processing', screenshots: [1, 2, 3].map((n) => ({ id: `s${n}`, position: n - 1, url: `https://img/${n}` })) })]]);
  expect(await screen.findByText(/^3 screenshots · /)).toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'Extracting' })).not.toHaveAttribute('aria-valuenow');
});

test('succeeded shows "Done · 2 recipes" with each title linking to the recipe; null title shows Untitled recipe', async () => {
  setup([[upload({ status: 'succeeded', recipeIds: ['r1', 'r-null'], createdAt: recent })]]);
  expect(await screen.findByText('Done · 2 recipes')).toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'Recipe r1' })).toHaveAttribute('href', '/recipes/r1');
  expect(await screen.findByRole('link', { name: 'Untitled recipe' })).toHaveAttribute('href', '/recipes/r-null');
  expect(screen.getByText(/· 4 min ago$/)).toBeInTheDocument();
});

test('one recipe uses the singular', async () => {
  setup([[upload({ status: 'succeeded', recipeIds: ['r1'] })]]);
  expect(await screen.findByText('Done · 1 recipe')).toBeInTheDocument();
});

test('no_recipe shows noRecipeReason and Retry; failed shows mapped message and Retry; no Dismiss anywhere', async () => {
  setup([[
    upload({ id: 'n', status: 'no_recipe', recipeIds: [], noRecipeReason: 'The screenshot shows a restaurant menu, not a recipe.' }),
    upload({ id: 'f', status: 'failed', recipeIds: [], failureCode: 'extractor_timeout' }),
  ]]);
  expect(await screen.findByText('No recipe found')).toBeInTheDocument();
  expect(screen.getByText('The screenshot shows a restaurant menu, not a recipe.')).toBeInTheDocument();
  expect(screen.getByText(/^Extraction took too long · /)).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
});

test('Retry calls retryUpload and the item moves to In progress', async () => {
  const f = setup([[upload({ id: 'f', status: 'failed', recipeIds: [] })]], {
    afterRetry: [upload({ id: 'f', status: 'pending', recipeIds: [] })],
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  const inProgress = await screen.findByRole('region', { name: 'In progress' });
  expect(within(inProgress).getByText('Extracting recipe…')).toBeInTheDocument();
  expect(f.mock.calls.some(([u, i]) => String(u) === '/v1/uploads/f/retry' && i?.method === 'POST')).toBe(true);
});

test('empty state links to Add', async () => {
  setup([[]]);
  expect(await screen.findByRole('link', { name: 'Add a recipe' })).toHaveAttribute('href', '/add');
});
