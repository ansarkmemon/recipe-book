import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { ToastHost } from '../src/components/Toast';
import { AddScreen } from '../src/screens/AddScreen';
import { clearDraft } from '../src/upload/draft';
import { jsonResponse, mockFetch, upload, withQueryClient } from './utils';

beforeEach(() => {
  clearDraft();
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

const png = (name: string) => new File(['x'], name, { type: 'image/png' });

function setup(handler: (attempt: number) => Response | Promise<Response>) {
  let attempt = 0;
  const f = mockFetch((url, init) => {
    if (url === '/v1/uploads' && init?.method === 'POST') return handler(++attempt);
    return jsonResponse({ items: [], nextCursor: null });
  });
  const Wrapper = withQueryClient();
  render(
    <Wrapper>
      <MemoryRouter initialEntries={['/add']}>
        <Routes>
          <Route path="/add" element={<AddScreen />} />
          <Route path="/" element={<h1>Recipes home</h1>} />
        </Routes>
        <Link to="/">Recipes tab</Link>
        <Link to="/add">Add tab</Link>
        <ToastHost />
      </MemoryRouter>
    </Wrapper>,
  );
  return f;
}

function pick(files: File[]) {
  const input = screen.getByLabelText('Choose screenshots', { selector: 'input' });
  fireEvent.change(input, { target: { files } });
}

const posts = (f: ReturnType<typeof mockFetch>) => f.mock.calls.filter(([, i]) => i?.method === 'POST');
const sentNames = (f: ReturnType<typeof mockFetch>, n: number) =>
  (posts(f)[n]![1]!.body as FormData).getAll('files').map((v) => (v as File).name);

test('file input only accepts png, jpeg and webp', () => {
  setup(() => jsonResponse(upload(), 202));
  expect(screen.getByLabelText('Choose screenshots', { selector: 'input' })).toHaveAttribute(
    'accept',
    'image/png,image/jpeg,image/webp',
  );
});

test('Extract is disabled with 0 files and while a request is in flight', async () => {
  let release!: () => void;
  const f = setup(() => new Promise((r) => (release = () => r(jsonResponse(upload({ status: 'pending' }), 202)))));
  const extract = screen.getByRole('button', { name: 'Extract recipe' });
  expect(extract).toBeDisabled();

  pick([png('a.png')]);
  expect(extract).toBeEnabled();
  fireEvent.click(extract);
  fireEvent.click(extract);
  expect(extract).toBeDisabled();
  await waitFor(() => expect(posts(f)).toHaveLength(1));
  fireEvent.click(extract);
  expect(posts(f)).toHaveLength(1);
  await act(async () => release());
});

test('selected screenshots show page numbers and can be removed', () => {
  setup(() => jsonResponse(upload(), 202));
  pick([png('a.png'), png('b.png')]);
  expect(screen.getByText('2 of 5')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Page 2' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Remove page 1' }));
  expect(screen.getByText('1 of 5')).toBeInTheDocument();
});

test('invalid picks show the validation message', () => {
  setup(() => jsonResponse(upload(), 202));
  pick([new File(['x'], 'doc.pdf', { type: 'application/pdf' })]);
  expect(screen.getByText("doc.pdf isn't a PNG, JPEG or WebP image")).toBeInTheDocument();
});

test('success clears the selection, shows the toast and navigates to /', async () => {
  const f = setup(() => jsonResponse(upload({ status: 'pending' }), 202));
  pick([png('p1.png'), png('p2.png')]);
  fireEvent.click(screen.getByRole('button', { name: 'Extract recipe' }));
  expect(await screen.findByRole('heading', { name: 'Recipes home' })).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent("Extracting… you'll find it in Uploads");
  expect(sentNames(f, 0)).toEqual(['p1.png', 'p2.png']);
});

test('failure keeps the selection, shows the error and a Retry that resends the same files in order', async () => {
  const f = setup((n) =>
    n === 1
      ? jsonResponse({ error: { code: 'screenshot_too_large', message: 'Each screenshot must be at most 10 MB' } }, 413)
      : jsonResponse(upload({ status: 'pending' }), 202),
  );
  pick([png('p1.png'), png('p2.png')]);
  fireEvent.click(screen.getByRole('button', { name: 'Extract recipe' }));
  expect(await screen.findByText('Each screenshot must be at most 10 MB')).toBeInTheDocument();
  expect(screen.getByText('2 of 5')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('heading', { name: 'Recipes home' });
  expect(sentNames(f, 1)).toEqual(['p1.png', 'p2.png']);
});

test('network failure shows the Tailscale message', async () => {
  setup(() => {
    throw new TypeError('Load failed');
  });
  pick([png('a.png')]);
  fireEvent.click(screen.getByRole('button', { name: 'Extract recipe' }));
  await waitFor(() => expect(screen.getByText("Can't reach your recipe book. Is Tailscale on?")).toBeInTheDocument());
});

test('a send that fails after leaving Add is reported, and the selection is still there with Retry', async () => {
  let fail!: () => void;
  setup(() => new Promise((_, reject) => (fail = () => reject(new TypeError('Load failed')))));
  pick([png('p1.png'), png('p2.png')]);
  fireEvent.click(screen.getByRole('button', { name: 'Extract recipe' }));
  fireEvent.click(screen.getByRole('link', { name: 'Recipes tab' }));
  await screen.findByRole('heading', { name: 'Recipes home' });

  await act(async () => fail());
  expect(await screen.findByRole('status')).toHaveTextContent("Upload didn't go through. Your screenshots are still in Add.");

  fireEvent.click(screen.getByRole('link', { name: 'Add tab' }));
  expect(await screen.findByText('2 of 5')).toBeInTheDocument();
  expect(screen.getByText("Can't reach your recipe book. Is Tailscale on?")).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});

test('a send that succeeds after leaving Add still clears the selection and shows the toast', async () => {
  let ok!: () => void;
  setup(() => new Promise((resolve) => (ok = () => resolve(jsonResponse(upload({ status: 'pending' }), 202)))));
  pick([png('p1.png')]);
  fireEvent.click(screen.getByRole('button', { name: 'Extract recipe' }));
  fireEvent.click(screen.getByRole('link', { name: 'Recipes tab' }));
  await screen.findByRole('heading', { name: 'Recipes home' });
  await waitFor(() => expect(ok).toBeTypeOf('function'));
  await act(async () => ok());
  expect(await screen.findByRole('status')).toHaveTextContent("Extracting… you'll find it in Uploads");
  fireEvent.click(screen.getByRole('link', { name: 'Add tab' }));
  expect(await screen.findByRole('button', { name: 'Choose screenshots' })).toBeInTheDocument();
});
