import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { RecipeDetail } from '../src/api/types';
import { RecipeScreen } from '../src/screens/RecipeScreen';
import { detail, jsonResponse, mockFetch, withQueryClient } from './utils';

afterEach(() => vi.unstubAllGlobals());

function setup(recipe: RecipeDetail | null) {
  const f = mockFetch((url, init) => {
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    if (url.startsWith('/v1/uploads')) return jsonResponse({ items: [], nextCursor: null });
    if (!recipe) return jsonResponse({ error: { code: 'not_found', message: 'Recipe not found' } }, 404);
    return jsonResponse(recipe);
  });
  const Wrapper = withQueryClient();
  render(
    <Wrapper>
      <MemoryRouter initialEntries={['/recipes/r1']}>
        <Routes>
          <Route path="/recipes/:id" element={<RecipeScreen />} />
          <Route path="/" element={<h1>Recipes home</h1>} />
        </Routes>
      </MemoryRouter>
    </Wrapper>,
  );
  return f;
}

test('renders groups with names, quantity column, muted preparation', async () => {
  setup(detail());
  await screen.findByRole('heading', { name: 'Garlic Butter Chicken Thighs', level: 1 });
  const group = screen.getByRole('list', { name: 'For the chicken' });
  const rows = within(group).getAllByRole('listitem');
  expect(rows[0]).toHaveTextContent('8chicken thighs, bone-in, skin-on');
  expect(within(rows[0]!).getByText(', bone-in, skin-on')).toHaveClass('text-muted');
  expect(rows[1]).toHaveTextContent('1 tspkosher salt');
});

test('empty ingredient name falls back to original_text', async () => {
  setup(detail({ ingredientGroups: [{ name: null, ingredients: [{ quantity: null, quantity_max: null, unit: null, name: '', preparation: null, original_text: 'a splash of milk' }] }] }));
  expect(await screen.findByText('a splash of milk')).toBeInTheDocument();
});

test('shows stats, ingredient count for servings, steps and notes', async () => {
  setup(detail());
  await screen.findByRole('heading', { level: 1 });
  const stats = screen.getByRole('list', { name: 'Recipe details' });
  expect(stats).toHaveTextContent('Prep15 min');
  expect(stats).toHaveTextContent('Cook20 min');
  expect(stats).toHaveTextContent('Total35 min');
  expect(stats).toHaveTextContent('Serves4');
  expect(screen.getByText('for 4')).toBeInTheDocument();
  expect(screen.getByText('Heat the oven to 200°C.')).toBeInTheDocument();
  expect(screen.getByText('Drumsticks work too.')).toBeInTheDocument();
});

test('omits missing Prep/Cook/Total/Serves; hides Steps/Notes sections when empty', async () => {
  setup(detail({ title: null, prepMinutes: null, cookMinutes: 20, totalMinutes: null, servings: null, steps: [], notes: [], description: null }));
  const title = await screen.findByRole('heading', { name: 'Untitled recipe', level: 1 });
  expect(title).toHaveClass('italic');
  const stats = screen.getByRole('list', { name: 'Recipe details' });
  expect(within(stats).getAllByRole('listitem')).toHaveLength(1);
  expect(screen.queryByRole('heading', { name: 'Steps' })).not.toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Notes' })).not.toBeInTheDocument();
  expect(screen.queryByText(/^for /)).not.toBeInTheDocument();
});

test('a recipe with no screenshots shows the placeholder header and no screenshots row', async () => {
  setup(detail({ screenshots: [], thumbnailUrl: null }));
  await screen.findByRole('heading', { level: 1 });
  expect(screen.getByTestId('image-placeholder')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /View original screenshots/ })).not.toBeInTheDocument();
});

test('warnings render as one banner whose link opens the screenshot viewer', async () => {
  setup(detail({
    warnings: ['Step 4 was cut off in the screenshot.', 'Servings were unclear.'],
    screenshots: [{ id: 's1', position: 0, url: 'https://img/1' }, { id: 's2', position: 1, url: 'https://img/2' }],
  }));
  const banner = await screen.findByRole('note');
  expect(banner).toHaveTextContent('Step 4 was cut off in the screenshot.');
  expect(banner).toHaveTextContent('Servings were unclear.');
  fireEvent.click(within(banner).getByRole('button', { name: 'Check the original' }));
  const viewer = screen.getByRole('dialog', { name: 'Original screenshots' });
  expect(within(viewer).getAllByRole('img')).toHaveLength(2);
  fireEvent.click(within(viewer).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

test('View original screenshots shows the count and opens the viewer', async () => {
  setup(detail());
  fireEvent.click(await screen.findByRole('button', { name: 'View original screenshots 1' }));
  expect(screen.getByRole('dialog', { name: 'Original screenshots' })).toBeInTheDocument();
});

test('Edited badge only when edited, with both dates in the footer', async () => {
  setup(detail({ edited: true, createdAt: '2026-11-12T10:00:00Z', updatedAt: '2026-11-14T10:00:00Z' }));
  expect(await screen.findByText('Edited')).toBeInTheDocument();
  expect(screen.getByText('Added 12 Nov 2026 · Edited 14 Nov 2026')).toBeInTheDocument();
});

test('unedited recipe has no badge and only the added date', async () => {
  setup(detail({ edited: false, createdAt: '2026-11-12T10:00:00Z' }));
  await screen.findByRole('heading', { level: 1 });
  expect(screen.queryByText('Edited')).not.toBeInTheDocument();
  expect(screen.getByText('Added 12 Nov 2026')).toBeInTheDocument();
});

test('edit button links to the edit screen', async () => {
  setup(detail());
  expect(await screen.findByRole('link', { name: 'Edit recipe' })).toHaveAttribute('href', '/recipes/r1/edit');
});

test('Delete from the menu confirms, deletes, navigates to /', async () => {
  const f = setup(detail());
  fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete recipe' }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByRole('heading', { name: 'Recipes home' })).toBeInTheDocument();
  expect(f.mock.calls.some(([u, i]) => String(u) === '/v1/recipes/r1' && i?.method === 'DELETE')).toBe(true);
});

test('404 shows "Recipe not found" with a link back to Recipes', async () => {
  setup(null);
  expect(await screen.findByText('Recipe not found')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Back to recipes' })).toHaveAttribute('href', '/');
});

describe('cooking mode', () => {
  beforeEach(() => localStorage.clear());

  test('tapping a step highlights it, dims earlier ones, shows the sticky Next step button', async () => {
    setup(detail());
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Next step' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Sear the thighs/ }));
    expect(screen.getByRole('button', { name: /Sear the thighs/ })).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('button', { name: /Heat the oven/ })).toHaveClass('opacity-45');
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByRole('button', { name: /Make the sauce/ })).toHaveAttribute('aria-current', 'step');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('button', { name: /Next step|Done/ })).not.toBeInTheDocument();
  });

  test('tapping an ingredient toggles its crossed-off state', async () => {
    setup(detail());
    const salt = await screen.findByRole('button', { name: /kosher salt/ });
    fireEvent.click(salt);
    expect(salt).toHaveAttribute('aria-pressed', 'true');
    expect(salt).toHaveClass('line-through');
    fireEvent.click(salt);
    expect(salt).toHaveAttribute('aria-pressed', 'false');
  });

  test('reopening the recipe restores the current step; Reset clears it', async () => {
    const r = detail();
    localStorage.setItem(
      'cooking:r1',
      JSON.stringify({ stepsKey: (await import('../src/cooking/store')).stepsKey(r.steps), currentStep: 1, crossedOff: ['0:0'], updatedAt: Date.now() }),
    );
    setup(r);
    expect(await screen.findByRole('button', { name: /Sear the thighs/ })).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('button', { name: /chicken thighs/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByRole('button', { name: /Sear the thighs/ })).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();
  });
});

test('header shows the cover when present, centred', async () => {
  setup(
    detail({
      thumbnailUrl: 'https://img/cover.jpg',
      cover: { url: 'https://img/cover.jpg', source: 'uploaded' },
      screenshots: [{ id: 's1', position: 0, url: 'https://img/s1.png' }],
    }),
  );
  await screen.findByRole('heading', { level: 1 });
  const img = document.querySelector('header img')!;
  expect(img).toHaveAttribute('src', 'https://img/cover.jpg');
  expect(img.className).not.toContain('object-top');
});

test('header without a cover shows the first screenshot from the top', async () => {
  // As the API returns it: with no cover, thumbnailUrl is the first screenshot.
  setup(detail({ thumbnailUrl: 'https://img/s1.png' }));
  await screen.findByRole('heading', { level: 1 });
  const img = document.querySelector('header img')!;
  expect(img).toHaveAttribute('src', 'https://img/s1.png');
  expect(img.className).toContain('object-top');
});
