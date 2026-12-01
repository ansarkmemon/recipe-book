import { act, renderHook } from '@testing-library/react';
import { useWakeLock } from '../src/cooking/useWakeLock';

let visibility: DocumentVisibilityState = 'visible';
beforeEach(() => {
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'wakeLock');
});

function fakeWakeLock() {
  const sentinels: { released: boolean; release: ReturnType<typeof vi.fn> }[] = [];
  const request = vi.fn(async () => {
    const s = { released: false, release: vi.fn(async () => { s.released = true; }) };
    sentinels.push(s);
    return s;
  });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  return { request, sentinels };
}

const flush = () => act(async () => {});

test('useWakeLock requests on mount, re-requests after visibilitychange, releases on unmount', async () => {
  const wl = fakeWakeLock();
  const { unmount } = renderHook(() => useWakeLock(true));
  await flush();
  expect(wl.request).toHaveBeenCalledWith('screen');
  expect(wl.request).toHaveBeenCalledTimes(1);

  // iOS drops the lock when the app is backgrounded.
  wl.sentinels[0]!.released = true;
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  expect(wl.request).toHaveBeenCalledTimes(1);
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await flush();
  expect(wl.request).toHaveBeenCalledTimes(2);

  unmount();
  expect(wl.sentinels[1]!.release).toHaveBeenCalled();
});

test('useWakeLock does nothing while inactive', async () => {
  const wl = fakeWakeLock();
  renderHook(() => useWakeLock(false));
  await flush();
  expect(wl.request).not.toHaveBeenCalled();
});

test('useWakeLock is silent without navigator.wakeLock or when the request is refused', async () => {
  const { unmount } = renderHook(() => useWakeLock(true));
  await flush();
  unmount();
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: vi.fn(async () => { throw new DOMException('denied', 'NotAllowedError'); }) } });
  const second = renderHook(() => useWakeLock(true));
  await flush();
  second.unmount();
});
