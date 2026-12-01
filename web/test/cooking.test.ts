import { act, renderHook } from '@testing-library/react';
import { createCookingStore, PROGRESS_TTL_MS, stepsKey, type ProgressStorage } from '../src/cooking/store';
import { useCookingProgress } from '../src/cooking/useCookingProgress';

function memory(): ProgressStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const steps = ['Heat oven', 'Sear', 'Sauce'];
const T0 = 1_000_000;

test('load returns empty progress when nothing stored', () => {
  const store = createCookingStore(memory(), () => T0);
  expect(store.load('r1', steps)).toEqual({ stepsKey: stepsKey(steps), currentStep: null, crossedOff: [], updatedAt: T0 });
});

test('save then load round-trips under cooking:<id>', () => {
  const s = memory();
  const store = createCookingStore(s, () => T0);
  store.save('r1', { stepsKey: stepsKey(steps), currentStep: 1, crossedOff: ['0:1'], updatedAt: T0 });
  expect(s.data.has('cooking:r1')).toBe(true);
  expect(store.load('r1', steps)).toMatchObject({ currentStep: 1, crossedOff: ['0:1'] });
});

test('progress older than 24h is discarded', () => {
  const s = memory();
  let now = T0;
  const store = createCookingStore(s, () => now);
  store.save('r1', { stepsKey: stepsKey(steps), currentStep: 2, crossedOff: [], updatedAt: T0 });
  now = T0 + PROGRESS_TTL_MS;
  expect(store.load('r1', steps).currentStep).toBe(2);
  now = T0 + PROGRESS_TTL_MS + 1;
  expect(store.load('r1', steps).currentStep).toBeNull();
  expect(PROGRESS_TTL_MS).toBe(86_400_000);
});

test('changing the steps resets progress', () => {
  const store = createCookingStore(memory(), () => T0);
  store.save('r1', { stepsKey: stepsKey(steps), currentStep: 2, crossedOff: ['0:0'], updatedAt: T0 });
  expect(store.load('r1', ['Heat oven', 'Sear']).currentStep).toBeNull();
  expect(store.load('r1', ['Heat oven', 'Sear', 'Sauce!']).crossedOff).toEqual([]);
});

test('stepsKey distinguishes step boundaries', () => {
  expect(stepsKey(['ab', 'c'])).not.toBe(stepsKey(['a', 'bc']));
  expect(stepsKey(steps)).toBe(stepsKey([...steps]));
});

test('load survives corrupt JSON and a throwing storage', () => {
  const s = memory();
  s.data.set('cooking:r1', '{nope');
  expect(createCookingStore(s, () => T0).load('r1', steps).currentStep).toBeNull();
  s.data.set('cooking:r1', JSON.stringify({ stepsKey: stepsKey(steps), currentStep: 'x', crossedOff: 5, updatedAt: T0 }));
  expect(createCookingStore(s, () => T0).load('r1', steps).currentStep).toBeNull();
  const broken: ProgressStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('x'); } };
  const store = createCookingStore(broken, () => T0);
  expect(store.load('r1', steps).currentStep).toBeNull();
  expect(() => store.save('r1', store.load('r1', steps))).not.toThrow();
  expect(() => store.reset('r1')).not.toThrow();
});

describe('useCookingProgress', () => {
  beforeEach(() => localStorage.clear());

  test('next advances and clears after the last step', () => {
    const { result } = renderHook(() => useCookingProgress('r1', steps));
    act(() => result.current.select(1));
    expect(result.current.currentStep).toBe(1);
    act(() => result.current.next());
    expect(result.current.currentStep).toBe(2);
    act(() => result.current.next());
    expect(result.current.currentStep).toBeNull();
  });

  test('toggle crosses off and back; progress persists across mounts; reset clears', () => {
    const first = renderHook(() => useCookingProgress('r1', steps));
    act(() => first.result.current.toggle('0:1'));
    act(() => first.result.current.select(2));
    expect(first.result.current.crossedOff.has('0:1')).toBe(true);
    first.unmount();

    const second = renderHook(() => useCookingProgress('r1', steps));
    expect(second.result.current.currentStep).toBe(2);
    expect(second.result.current.hasProgress).toBe(true);
    act(() => second.result.current.toggle('0:1'));
    expect(second.result.current.crossedOff.has('0:1')).toBe(false);
    act(() => second.result.current.reset());
    expect(second.result.current.currentStep).toBeNull();
    expect(second.result.current.hasProgress).toBe(false);
    expect(localStorage.getItem('cooking:r1')).toBeNull();
  });

  test('editing the steps while mounted resets progress', () => {
    const { result, rerender } = renderHook(({ s }) => useCookingProgress('r1', s), { initialProps: { s: steps } });
    act(() => result.current.select(2));
    rerender({ s: ['Only one step now'] });
    expect(result.current.currentStep).toBeNull();
  });
});
