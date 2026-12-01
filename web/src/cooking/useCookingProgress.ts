import { useCallback, useMemo, useState } from 'react';
import { createCookingStore, stepsKey, type CookingProgress, type ProgressStorage } from './store';

const noStorage: ProgressStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

function deviceStorage(): ProgressStorage {
  try {
    return window.localStorage ?? noStorage;
  } catch {
    return noStorage;
  }
}

export function useCookingProgress(recipeId: string, steps: string[]) {
  const store = useMemo(() => createCookingStore(deviceStorage(), Date.now), []);
  const key = stepsKey(steps);
  const [state, setState] = useState<{ id: string; key: string; p: CookingProgress }>(() => ({
    id: recipeId,
    key,
    p: store.load(recipeId, steps),
  }));

  // Recipe changed or its steps were edited: reload (which resets on a steps mismatch).
  let progress = state.p;
  if (state.id !== recipeId || state.key !== key) {
    progress = store.load(recipeId, steps);
    setState({ id: recipeId, key, p: progress });
  }

  const update = useCallback(
    (change: (p: CookingProgress) => Partial<CookingProgress>) => {
      setState((s) => {
        const p = { ...s.p, ...change(s.p), updatedAt: Date.now() };
        store.save(s.id, p);
        return { ...s, p };
      });
    },
    [store],
  );

  const crossedOff = useMemo(() => new Set(progress.crossedOff), [progress.crossedOff]);

  return {
    currentStep: progress.currentStep,
    select: (i: number) => update(() => ({ currentStep: i })),
    next: () =>
      update((p) => ({
        currentStep: p.currentStep === null || p.currentStep + 1 >= steps.length ? null : p.currentStep + 1,
      })),
    crossedOff,
    toggle: (k: string) =>
      update((p) => ({ crossedOff: p.crossedOff.includes(k) ? p.crossedOff.filter((x) => x !== k) : [...p.crossedOff, k] })),
    reset: () => {
      store.reset(recipeId);
      setState((s) => ({ ...s, p: { stepsKey: key, currentStep: null, crossedOff: [], updatedAt: Date.now() } }));
    },
    hasProgress: progress.currentStep !== null || progress.crossedOff.length > 0,
  };
}
