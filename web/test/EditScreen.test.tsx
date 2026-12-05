import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { RecipeDetail } from '../src/api/types';
import { ToastHost } from '../src/components/Toast';
import { EditScreen } from '../src/screens/EditScreen';
import { CoverImageError, shrinkImage } from '../src/upload/shrinkImage';
import { detail, jsonResponse, mockFetch, withQueryClient } from './utils';

vi.mock('../src/upload/shrinkImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/upload/shrinkImage')>()),
  shrinkImage: vi.fn(),
}));

const SAVED_COVER = { url: 'https://img/c.jpg', source: 'uploaded' as const };
let coverResponse: () => Response;

beforeEach(() => {
  vi.mocked(shrinkImage).mockReset().mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() }));
  coverResponse = () => jsonResponse(detail({ cover: SAVED_COVER, thumbnailUrl: SAVED_COVER.url }));
});
afterEach(() => vi.unstubAllGlobals());

function setup(recipe: RecipeDetail, putResponse?: () => Response) {
  const f = mockFetch((url, init) => {
    if (url.endsWith('/cover')) return coverResponse();
    if (init?.method === 'PUT') return putResponse ? putResponse() : jsonResponse({ ...recipe, ...JSON.parse(String(init.body)), edited: true });
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    if (url.startsWith('/v1/uploads')) return jsonResponse({ items: [], nextCursor: null });
    return jsonResponse(recipe);
  });
  const router = createMemoryRouter(
    [
      { path: '/recipes/:id/edit', element: <EditScreen /> },
      { path: '/recipes/:id', element: <h1>Recipe page</h1> },
      { path: '/', element: <h1>Recipes home</h1> },
    ],
    { initialEntries: ['/recipes/r1', '/recipes/r1/edit'], initialIndex: 1 },
  );
  const Wrapper = withQueryClient();
  render(
    <Wrapper>
      <RouterProvider router={router} />
      <ToastHost />
    </Wrapper>,
  );
  return f;
}

const calls = (f: ReturnType<typeof mockFetch>) =>
  f.mock.calls.filter(([, i]) => i?.method && i.method !== 'GET').map(([u, i]) => `${i!.method} ${u}`);

async function pickPhoto() {
  const inputEl = await screen.findByLabelText('Change photo');
  fireEvent.change(inputEl, { target: { files: [new File(['p'], 'p.jpg', { type: 'image/jpeg' })] } });
  await waitFor(() => expect(screen.getByRole('img', { name: 'Cover' })).toHaveAttribute('src', 'blob:preview'));
}

const putBody = (f: ReturnType<typeof mockFetch>) => JSON.parse(String(f.mock.calls.find(([, i]) => i?.method === 'PUT')![1]!.body));

test('servings shows a stepper when numeric, a text field otherwise', async () => {
  setup(detail({ servings: '4' }));
  await screen.findByLabelText('Title');
  fireEvent.click(screen.getByRole('button', { name: 'More servings' }));
  expect(screen.getByLabelText('Servings')).toHaveValue('5');
  fireEvent.click(screen.getByRole('button', { name: 'Fewer servings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Fewer servings' }));
  expect(screen.getByLabelText('Servings')).toHaveValue('3');
});

test('non-numeric servings has no stepper', async () => {
  setup(detail({ servings: '12 cookies' }));
  expect(await screen.findByLabelText('Servings')).toHaveValue('12 cookies');
  expect(screen.queryByRole('button', { name: 'More servings' })).not.toBeInTheDocument();
});

test('unit picker offers every API unit plus none', async () => {
  setup(detail());
  const unit = (await screen.findAllByLabelText('Unit'))[1]!;
  expect(unit).toHaveValue('tsp');
  const options = within(unit).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
  expect(options[0]).toBe('');
  expect(options).toContain('fl_oz');
  expect(options).toHaveLength(21);
});

test('Save sends PUT with edits and returns to the recipe', async () => {
  const f = setup(detail());
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Lemon chicken' } });
  fireEvent.change(screen.getAllByLabelText(/^Step \d/)[0]!, { target: { value: 'Preheat to 220°C.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add step' }));
  fireEvent.change(screen.getAllByLabelText(/^Step \d/)[3]!, { target: { value: 'Rest 5 minutes.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('heading', { name: 'Recipe page' })).toBeInTheDocument();
  const b = putBody(f);
  expect(b.title).toBe('Lemon chicken');
  expect(b.steps).toEqual(['Preheat to 220°C.', 'Sear the thighs.', 'Make the sauce.', 'Rest 5 minutes.']);
});

test('invalid fields block Save and show messages', async () => {
  const f = setup(detail());
  fireEvent.change(await screen.findByLabelText('Cook'), { target: { value: 'soon' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Enter whole minutes')).toBeInTheDocument();
  expect(f.mock.calls.some(([, i]) => i?.method === 'PUT')).toBe(false);
});

test('API error keeps the form and shows the message', async () => {
  setup(detail(), () => jsonResponse({ error: { code: 'validation_error', message: 'Title is too long' } }, 400));
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'x' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Title is too long')).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toHaveValue('x');
});

test('Cancel with unsaved changes asks to confirm', async () => {
  setup(detail());
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Changed' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(within(dialog).getByText('Discard changes?')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Title')).toHaveValue('Changed');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }));
  expect(await screen.findByRole('heading', { name: 'Recipe page' })).toBeInTheDocument();
});

test('Cancel without changes leaves immediately', async () => {
  setup(detail());
  await screen.findByLabelText('Title');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('heading', { name: 'Recipe page' })).toBeInTheDocument();
});

test('add and remove ingredients, groups and notes', async () => {
  const f = setup(detail());
  await screen.findByLabelText('Title');
  fireEvent.click(screen.getByRole('button', { name: 'Add group' }));
  const groupNames = screen.getAllByLabelText('Group name');
  fireEvent.change(groupNames[1]!, { target: { value: 'For the sauce' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Add ingredient' })[1]!);
  fireEvent.change(screen.getAllByLabelText('Ingredient')[2]!, { target: { value: 'butter' } });
  fireEvent.click(screen.getByRole('button', { name: 'Remove kosher salt' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove note 1' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Recipe page' });
  const b = putBody(f);
  expect(b.ingredient_groups.map((g: { name: string }) => g.name)).toEqual(['For the chicken', 'For the sauce']);
  expect(b.ingredient_groups[0].ingredients.map((i: { name: string }) => i.name)).toEqual(['chicken thighs']);
  expect(b.ingredient_groups[1].ingredients[0]).toMatchObject({ name: 'butter', original_text: 'butter' });
  expect(b.notes).toEqual([]);
});

test('private toggle is sent', async () => {
  const f = setup(detail({ private: false }));
  fireEvent.click(await screen.findByRole('switch', { name: 'Private' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Recipe page' });
  expect(putBody(f).private).toBe(true);
});

test('Delete recipe confirms, deletes and goes home', async () => {
  const f = setup(detail());
  fireEvent.click(await screen.findByRole('button', { name: 'Delete recipe' }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
  expect(await screen.findByRole('heading', { name: 'Recipes home' })).toBeInTheDocument();
  await waitFor(() => expect(f.mock.calls.some(([, i]) => i?.method === 'DELETE')).toBe(true));
});

test('shows the current picture; no Remove without a cover', async () => {
  setup(detail({ thumbnailUrl: 'https://img/s1.png', cover: null }));
  expect(await screen.findByRole('img', { name: 'Cover' })).toHaveAttribute('src', 'https://img/s1.png');
  expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument();
});

test('picking a photo marks the form dirty', async () => {
  setup(detail());
  await pickPhoto();
  expect(screen.getByRole('button', { name: 'Remove photo' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByText('Discard changes?')).toBeInTheDocument();
});

test('cover-only change skips recipe PUT', async () => {
  const f = setup(detail());
  await pickPhoto();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('heading', { name: 'Recipe page' })).toBeInTheDocument();
  expect(calls(f)).toEqual(['PUT /v1/recipes/r1/cover']);
  expect(vi.mocked(shrinkImage)).toHaveBeenCalledTimes(1);
});

test('text and cover change: recipe PUT then cover PUT, in order', async () => {
  const f = setup(detail());
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'New title' } });
  await pickPhoto();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Recipe page' });
  expect(calls(f)).toEqual(['PUT /v1/recipes/r1', 'PUT /v1/recipes/r1/cover']);
});

test('remove photo sends DELETE for the cover only', async () => {
  const f = setup(detail({ cover: SAVED_COVER, thumbnailUrl: SAVED_COVER.url }));
  fireEvent.click(await screen.findByRole('button', { name: 'Remove photo' }));
  expect(screen.queryByRole('button', { name: 'Remove photo' })).not.toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Cover' })).toHaveAttribute('src', 'https://img/s1.png');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Recipe page' });
  expect(calls(f)).toEqual(['DELETE /v1/recipes/r1/cover']);
});

test('cover failure keeps the screen open; retry only resends the cover', async () => {
  coverResponse = () => jsonResponse({ error: { code: 'internal_error', message: 'x' } }, 500);
  const f = setup(detail());
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'New title' } });
  await pickPhoto();
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText("Recipe saved, but the cover didn't upload. Try Save again.")).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Recipe page' })).not.toBeInTheDocument();

  coverResponse = () => jsonResponse(detail({ cover: SAVED_COVER, thumbnailUrl: SAVED_COVER.url }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Recipe page' });
  expect(calls(f)).toEqual(['PUT /v1/recipes/r1', 'PUT /v1/recipes/r1/cover', 'PUT /v1/recipes/r1/cover']);
});

test('unusable photo shows an error and leaves the form clean', async () => {
  vi.mocked(shrinkImage).mockRejectedValue(new CoverImageError());
  setup(detail());
  const inputEl = await screen.findByLabelText('Change photo');
  fireEvent.change(inputEl, { target: { files: [new File(['p'], 'p.heic')] } });
  expect(await screen.findByText("This photo couldn't be used")).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('heading', { name: 'Recipe page' })).toBeInTheDocument();
});
