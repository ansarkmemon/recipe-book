import { useState } from 'react';

interface Props {
  src: string | null;
  alt: string;
  className?: string;
  /** Called once per src on the first load error, e.g. to refetch a fresh presigned URL. */
  onExpired?: () => void;
}

export function RemoteImage({ src, alt, className = '', onExpired }: Props) {
  // Error count keyed by src, so a fresh URL gets a fresh attempt.
  const [errors, setErrors] = useState<{ src: string | null; count: number }>({ src, count: 0 });
  const count = errors.src === src ? errors.count : 0;

  if (!src || count >= 2) return <ImagePlaceholder className={className} />;

  return (
    <img
      src={src}
      alt={alt}
      className={`object-cover ${className}`}
      loading="lazy"
      decoding="async"
      onError={() => {
        if (count === 0) onExpired?.();
        setErrors({ src, count: count + 1 });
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
