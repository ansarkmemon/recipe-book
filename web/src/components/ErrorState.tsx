import { isUnreachable } from '../api/client';

export const UNREACHABLE_MESSAGE = "Can't reach your recipe book. Is Tailscale on?";

export function errorMessage(error: unknown): string {
  if (isUnreachable(error)) return UNREACHABLE_MESSAGE;
  return error instanceof Error ? error.message : 'Something went wrong';
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-4 px-5 py-10">
      <p className="text-lg font-semibold">{errorMessage(error)}</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-xl border border-line bg-card px-5 font-semibold"
      >
        Retry
      </button>
    </div>
  );
}
