import { RemoteImage } from '../components/RemoteImage';

interface Props {
  /** What to preview: the picked photo's object URL, else the saved cover or screenshot fallback. */
  src: string | null;
  canRemove: boolean;
  /** Shrinking a picked photo. */
  busy: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}

const btn = 'flex min-h-11 flex-1 items-center justify-center rounded-xl border border-line bg-card px-3 font-semibold';

export function CoverField({ src, canRemove, busy, onPick, onRemove }: Props) {
  return (
    <div>
      <span className="mb-1.5 block text-sm font-semibold text-muted">Cover</span>
      <RemoteImage src={src} alt="Cover" className="aspect-video w-full rounded-2xl" />
      <div className="mt-2 flex gap-2">
        <label className={`${btn} cursor-pointer text-accent ${busy ? 'opacity-50' : ''}`}>
          {busy ? 'Preparing photo…' : 'Change photo'}
          <input
            type="file"
            accept="image/*"
            aria-label="Change photo"
            disabled={busy}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Clear so picking the same photo again still fires a change.
              e.target.value = '';
              if (file) onPick(file);
            }}
          />
        </label>
        {canRemove && (
          <button type="button" onClick={onRemove} disabled={busy} className={`${btn} text-danger`}>
            Remove photo
          </button>
        )}
      </div>
    </div>
  );
}
