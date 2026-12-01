import { useState } from 'react';

interface Props {
  src: string | null;
  alt: string;
  className?: string;
  /** Called at most once per image, on its first load error, e.g. to refetch a fresh presigned URL. */
  onExpired?: () => void;
}

/** Presigned URLs change on every refetch; the image behind them doesn't. Identify it by path. */
export function imageIdentity(src: string): string {
  const q = src.indexOf('?');
  return q === -1 ? src : src.slice(0, q);
}

interface State {
  identity: string | null;
  /** The URL actually rendered. Kept across re-signed URLs so the image isn't downloaded again. */
  shown: string | null;
  errors: number;
}

const fresh = (src: string | null): State => ({ identity: src && imageIdentity(src), shown: src, errors: 0 });

export function RemoteImage({ src, alt, className = '', onExpired }: Props) {
  const [state, setState] = useState<State>(() => fresh(src));

  // Derive the next state during render when the src prop changes.
  let s = state;
  const identity = src && imageIdentity(src);
  if (identity !== state.identity) {
    s = fresh(src);
  } else if (src !== state.shown && state.errors === 1) {
    // We asked for a fresh URL after an error: use it (once).
    s = { ...state, shown: src };
  }
  if (s !== state) setState(s);

  if (!s.shown || s.errors >= 2) return <ImagePlaceholder className={className} />;

  return (
    <img
      src={s.shown}
      alt={alt}
      className={`object-cover ${className}`}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (s.errors === 0) onExpired?.();
        // A second error, on the refreshed URL or if no fresh one ever arrives, gives up for good.
        setState({ ...s, errors: s.errors + 1 });
      }}
    />
  );
}

/** The plate illustration from the mockups. */
export function ImagePlaceholder({ className = '' }: { className?: string }) {
  return (
    <div data-testid="image-placeholder" aria-hidden="true" className={`grid place-items-center bg-[#e8dccb] ${className}`}>
      <div className="grid aspect-square w-1/2 max-w-40 place-items-center rounded-full bg-[#f6f2ec]">
        <div className="aspect-square w-3/5 rounded-full bg-[#d69a4e]" />
      </div>
    </div>
  );
}
