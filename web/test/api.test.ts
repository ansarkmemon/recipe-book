import { ApiError, NetworkError, isUnreachable } from '../src/api/client';
import { createUpload, deleteRecipe, listRecipes, removeCover, retryUpload, setCover } from '../src/api/endpoints';
import { detail, jsonResponse, mockFetch, upload } from './utils';

afterEach(() => vi.unstubAllGlobals());

test('listRecipes encodes q and sends the default limit', async () => {
  const f = mockFetch(() => jsonResponse({ items: [], nextCursor: null }));
  await listRecipes({ q: 'chicken & rice' });
  expect(f.mock.calls[0]![0]).toBe('/v1/recipes?q=chicken+%26+rice&limit=20');
});

test('listRecipes omits whitespace-only q and passes cursor', async () => {
  const f = mockFetch(() => jsonResponse({ items: [], nextCursor: null }));
  await listRecipes({ q: '   ', cursor: 'abc' });
  expect(f.mock.calls[0]![0]).toBe('/v1/recipes?cursor=abc&limit=20');
});

test('non-2xx throws ApiError with envelope code and message', async () => {
  mockFetch(() => jsonResponse({ error: { code: 'not_retryable', message: 'Upload cannot be retried' } }, 409));
  const err = await retryUpload('u1').catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err).toMatchObject({ status: 409, code: 'not_retryable', message: 'Upload cannot be retried' });
});

test('non-JSON error body falls back to http_<status>', async () => {
  mockFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }));
  const err = await listRecipes({}).catch((e: unknown) => e);
  expect(err).toMatchObject({ status: 502, code: 'http_502', message: 'Something went wrong (502)' });
});

test('fetch rejection throws NetworkError', async () => {
  mockFetch(() => {
    throw new TypeError('Load failed');
  });
  const err = await listRecipes({}).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(NetworkError);
});

test('deleteRecipe resolves undefined on 204', async () => {
  const f = mockFetch(() => new Response(null, { status: 204 }));
  await expect(deleteRecipe('r1')).resolves.toBeUndefined();
  expect(f.mock.calls[0]![1]?.method).toBe('DELETE');
});

test('createUpload sends files in order under field "files"', async () => {
  const f = mockFetch(() => jsonResponse(upload({ status: 'pending' }), 202));
  const files = ['p1.png', 'p2.png', 'p3.png'].map((n) => new File(['x'], n, { type: 'image/png' }));
  await createUpload(files);
  const body = f.mock.calls[0]![1]?.body as FormData;
  expect(body.getAll('files').map((v) => (v as File).name)).toEqual(['p1.png', 'p2.png', 'p3.png']);
  expect(f.mock.calls[0]![1]?.method).toBe('POST');
});

test('isUnreachable is true for network errors and gateway statuses only', () => {
  expect(isUnreachable(new NetworkError('x'))).toBe(true);
  expect(isUnreachable(new ApiError(503, 'http_503', 'x'))).toBe(true);
  expect(isUnreachable(new ApiError(404, 'not_found', 'x'))).toBe(false);
  expect(isUnreachable(new Error('x'))).toBe(false);
});

test('setCover PUTs the image as multipart field "file"', async () => {
  const f = mockFetch(() => jsonResponse(detail()));
  const image = new Blob(['x'], { type: 'image/jpeg' });
  await setCover('r1', image);
  const [url, init] = f.mock.calls[0]!;
  expect(url).toBe('/v1/recipes/r1/cover');
  expect(init?.method).toBe('PUT');
  const body = init?.body as FormData;
  expect(body).toBeInstanceOf(FormData);
  expect(body.get('file')).toBeInstanceOf(Blob);
  expect([...body.keys()]).toEqual(['file']);
});

test('removeCover DELETEs the cover', async () => {
  const f = mockFetch(() => jsonResponse(detail()));
  await removeCover('r1');
  expect(f.mock.calls[0]![0]).toBe('/v1/recipes/r1/cover');
  expect(f.mock.calls[0]![1]?.method).toBe('DELETE');
});
