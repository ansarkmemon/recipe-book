import { renderHook, waitFor } from '@testing-library/react';
import { recipeKeys } from '../src/queries/keys';
import { useSaveCover } from '../src/queries/recipes';
import { useHasActiveUploads, useUploads } from '../src/queries/uploads';
import { detail, jsonResponse, mockFetch, newQueryClient, upload, withQueryClient } from './utils';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function uploadsFetch(sequence: ReturnType<typeof upload>[][]) {
  let call = 0;
  return mockFetch((url) => {
    if (!url.startsWith('/v1/uploads')) return jsonResponse({ items: [], nextCursor: null });
    const items = sequence[Math.min(call++, sequence.length - 1)]!;
    return jsonResponse({ items, nextCursor: null });
  });
}

const uploadCalls = (f: ReturnType<typeof mockFetch>) => f.mock.calls.filter(([u]) => String(u).startsWith('/v1/uploads')).length;

test('useUploads polls every 3s while an upload is processing and stops after', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const f = uploadsFetch([[upload({ status: 'processing' })], [upload({ status: 'succeeded' })]]);
  const { result } = renderHook(() => useUploads(), { wrapper: withQueryClient() });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(uploadCalls(f)).toBe(1);

  await vi.advanceTimersByTimeAsync(3000);
  await waitFor(() => expect(result.current.data?.pages[0]!.items[0]!.status).toBe('succeeded'));
  expect(uploadCalls(f)).toBe(2);

  await vi.advanceTimersByTimeAsync(9000);
  expect(uploadCalls(f)).toBe(2);
});

test('useUploads invalidates recipe lists when an upload finishes', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  uploadsFetch([[upload({ status: 'processing' })], [upload({ status: 'succeeded' })]]);
  const client = newQueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const { result } = renderHook(() => useUploads(), { wrapper: withQueryClient(client) });
  await waitFor(() => expect(result.current.data).toBeDefined());
  expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['recipes', 'list'] });

  await vi.advanceTimersByTimeAsync(3000);
  await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['recipes', 'list'] }));
});

test('useHasActiveUploads reflects pending or processing uploads', async () => {
  uploadsFetch([[upload({ status: 'pending' }), upload({ id: 'u2', status: 'failed' })]]);
  const { result } = renderHook(() => useHasActiveUploads(), { wrapper: withQueryClient() });
  await waitFor(() => expect(result.current).toBe(true));
});

test('useSaveCover stores the returned recipe and invalidates recipe lists', async () => {
  const saved = detail({ cover: null, thumbnailUrl: 'https://img/s1.png' });
  const f = mockFetch(() => jsonResponse(saved));
  const client = newQueryClient();
  client.setQueryData(recipeKeys.list(''), { pages: [], pageParams: [] });
  const { result } = renderHook(() => useSaveCover(), { wrapper: withQueryClient(client) });
  result.current.mutate({ id: 'r1', change: { kind: 'remove' } });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(f.mock.calls[0]![1]?.method).toBe('DELETE');
  expect(client.getQueryData(recipeKeys.detail('r1'))).toEqual(saved);
  expect(client.getQueryState(recipeKeys.list(''))?.isInvalidated).toBe(true);
});

test('useSaveCover set sends PUT', async () => {
  const f = mockFetch(() => jsonResponse(detail()));
  const { result } = renderHook(() => useSaveCover(), { wrapper: withQueryClient() });
  result.current.mutate({ id: 'r1', change: { kind: 'set', image: new Blob(['x']) } });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(f.mock.calls[0]![1]?.method).toBe('PUT');
});
