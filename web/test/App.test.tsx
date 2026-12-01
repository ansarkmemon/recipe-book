import { render, screen } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { App } from '../src/App';
import { TabBar } from '../src/components/TabBar';
import { jsonResponse, mockFetch, withQueryClient } from './utils';

beforeEach(() => {
  mockFetch(() => jsonResponse({ items: [], nextCursor: null }));
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} });
});
afterEach(() => vi.unstubAllGlobals());

function renderAt(path: string) {
  const Wrapper = withQueryClient();
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  return render(
    <Wrapper>
      <RouterProvider router={router} />
    </Wrapper>,
  );
}

test('shows Recipes, Add and Uploads tabs', () => {
  renderAt('/');
  const nav = screen.getByRole('navigation', { name: 'Main' });
  expect(nav).toContainElement(screen.getByRole('link', { name: 'Recipes' }));
  expect(nav).toContainElement(screen.getByRole('link', { name: 'Add' }));
  expect(nav).toContainElement(screen.getByRole('link', { name: /^Uploads/ }));
});

test('active tab follows the route', () => {
  renderAt('/uploads');
  expect(screen.getByRole('link', { name: /^Uploads/ })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('link', { name: 'Recipes' })).not.toHaveAttribute('aria-current');
});

test('recipes tab stays active on a recipe page', () => {
  renderAt('/recipes/abc');
  expect(screen.getByRole('link', { name: 'Recipes' })).toHaveAttribute('aria-current', 'page');
});

test('hides the tab bar on /recipes/:id/edit', () => {
  renderAt('/recipes/abc/edit');
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
});

test('uploads badge renders when uploadsBadge is true', () => {
  const { rerender } = render(
    <MemoryRouter>
      <TabBar uploadsBadge={false} />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Uploads' })).toBeInTheDocument();
  rerender(
    <MemoryRouter>
      <TabBar uploadsBadge />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Uploads, extraction in progress' })).toBeInTheDocument();
});
