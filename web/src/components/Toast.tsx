import { useEffect, useSyncExternalStore } from 'react';

// A single app-wide toast. Module state, so any screen can show one and it survives navigation.
let current: { id: number; message: string } | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showToast(message: string) {
  current = { id: (current?.id ?? 0) + 1, message };
  emit();
}

export const useToast = () => showToast;

export const TOAST_MS = 4000;

export function ToastHost() {
  const toast = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => {
      if (current?.id === toast.id) {
        current = null;
        emit();
      }
    }, TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-40 flex justify-center px-5">
      <div role="status" aria-live="polite">
        {toast && (
          <div className="rounded-2xl bg-ink px-5 py-3 font-medium text-bg shadow-lg">{toast.message}</div>
        )}
      </div>
    </div>
  );
}
