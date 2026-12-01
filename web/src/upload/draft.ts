import { useSyncExternalStore } from 'react';
import type { Selected } from './selection';

/**
 * The screenshots being added, kept outside the Add screen so leaving it mid-send never loses them
 * (spec anti-goal: losing an upload). Cleared only after the API accepts the upload.
 */
export interface Draft {
  selected: Selected[];
  /** Validation messages from the last pick. */
  errors: string[];
  sending: boolean;
  /** The last send failure, shown with Retry until the next send or a change to the selection. */
  sendError: unknown;
}

const EMPTY: Draft = { selected: [], errors: [], sending: false, sendError: null };
let draft: Draft = EMPTY;
const listeners = new Set<() => void>();

export function getDraft(): Draft {
  return draft;
}

export function updateDraft(patch: Partial<Draft>): void {
  draft = { ...draft, ...patch };
  listeners.forEach((l) => l());
}

export function clearDraft(): void {
  draft.selected.forEach((s) => URL.revokeObjectURL(s.previewUrl));
  draft = EMPTY;
  listeners.forEach((l) => l());
}

export function useDraft(): Draft {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getDraft,
  );
}
