import { useState } from 'react';
import type { Screenshot } from '../api/types';
import { CloseIcon } from './Icons';
import { RemoteImage } from './RemoteImage';

export function ScreenshotViewer({ screenshots, onClose, onExpired }: { screenshots: Screenshot[]; onClose: () => void; onExpired?: () => void }) {
  const ordered = [...screenshots].sort((a, b) => a.position - b.position);
  const [page, setPage] = useState(0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Original screenshots"
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="flex items-center justify-between px-4 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-2">
        <span className="text-sm font-semibold">
          {page + 1} / {ordered.length}
        </span>
        <button type="button" aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-full bg-white/15">
          <CloseIcon />
        </button>
      </div>
      <div
        className="flex flex-1 snap-x snap-mandatory overflow-x-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          setPage(Math.round(el.scrollLeft / Math.max(el.clientWidth, 1)));
        }}
      >
        {ordered.map((s, i) => (
          <div key={s.id} className="flex w-full shrink-0 snap-center items-center justify-center p-2 pb-[calc(env(safe-area-inset-bottom)+0.5rem)]">
            <RemoteImage src={s.url} alt={`Screenshot ${i + 1}`} onExpired={onExpired} className="max-h-full max-w-full !object-contain" />
          </div>
        ))}
      </div>
    </div>
  );
}
