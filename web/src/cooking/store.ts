// Cooking progress per recipe, kept on the device. Plain functions + a storage adapter so the
// same store works with localStorage now and AsyncStorage (React Native) later.

export interface CookingProgress {
  stepsKey: string;
  currentStep: number | null;
  crossedOff: string[];
  updatedAt: number;
}

export interface ProgressStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const PROGRESS_TTL_MS = 86_400_000;

/** Stable fingerprint of the steps: progress is reset when a recipe's steps are edited. */
export function stepsKey(steps: string[]): string {
  const text = steps.join('\u001e');
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${steps.length}:${(h >>> 0).toString(36)}`;
}

const keyFor = (recipeId: string) => `cooking:${recipeId}`;

function isProgress(v: unknown): v is CookingProgress {
  const p = v as CookingProgress;
  return (
    typeof p === 'object' &&
    p !== null &&
    typeof p.stepsKey === 'string' &&
    (p.currentStep === null || Number.isInteger(p.currentStep)) &&
    Array.isArray(p.crossedOff) &&
    p.crossedOff.every((k) => typeof k === 'string') &&
    typeof p.updatedAt === 'number'
  );
}

export function createCookingStore(storage: ProgressStorage, now: () => number) {
  const empty = (steps: string[]): CookingProgress => ({
    stepsKey: stepsKey(steps),
    currentStep: null,
    crossedOff: [],
    updatedAt: now(),
  });

  return {
    load(recipeId: string, steps: string[]): CookingProgress {
      try {
        const raw = storage.getItem(keyFor(recipeId));
        if (!raw) return empty(steps);
        const p: unknown = JSON.parse(raw);
        if (!isProgress(p)) return empty(steps);
        if (now() - p.updatedAt > PROGRESS_TTL_MS) return empty(steps);
        if (p.stepsKey !== stepsKey(steps)) return empty(steps);
        if (p.currentStep !== null && (p.currentStep < 0 || p.currentStep >= steps.length)) return empty(steps);
        return p;
      } catch {
        return empty(steps);
      }
    },
    save(recipeId: string, p: CookingProgress): void {
      try {
        storage.setItem(keyFor(recipeId), JSON.stringify(p));
      } catch {
        // Storage blocked or full: progress just isn't remembered.
      }
    },
    reset(recipeId: string): void {
      try {
        storage.removeItem(keyFor(recipeId));
      } catch {
        // ignore
      }
    },
  };
}
