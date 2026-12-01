import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

export interface SwipeAction {
  label: string;
  icon: ReactNode;
  tone: 'neutral' | 'danger';
  /** Either navigate (`to`) or run `onPress`. */
  to?: string;
  onPress?: () => void;
}

const ACTION_WIDTH = 84;

/** A row that reveals actions when swiped left (iOS Mail style). */
export function SwipeRow({ actions, children }: { actions: SwipeAction[]; children: ReactNode }) {
  const width = actions.length * ACTION_WIDTH;
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; base: number; axis: 'x' | 'y' | null } | null>(null);
  const moved = useRef(false);

  const end = () => {
    if (!start.current) return;
    setDragging(false);
    setOffset((o) => (o < -width / 2 ? -width : 0));
    start.current = null;
  };

  return (
    <div data-testid="swipe-row" className="relative overflow-hidden">
      <div className="absolute inset-y-0 right-0 flex" style={{ width }}>
        {actions.map((a) => {
          const cls = `flex flex-1 flex-col items-center justify-center gap-1 text-sm font-semibold ${
            a.tone === 'danger' ? 'bg-danger text-white' : 'bg-surface text-ink'
          }`;
          const content = (
            <>
              {a.icon}
              {a.label}
            </>
          );
          return a.to ? (
            <Link key={a.label} to={a.to} className={cls} aria-label={a.label}>
              {content}
            </Link>
          ) : (
            <button
              key={a.label}
              type="button"
              className={cls}
              aria-label={a.label}
              onClick={() => {
                setOffset(0);
                a.onPress?.();
              }}
            >
              {content}
            </button>
          );
        })}
      </div>
      <div
        className={`relative bg-bg ${dragging ? '' : 'transition-transform duration-200'}`}
        style={{ transform: `translateX(${offset}px)`, touchAction: 'pan-y' }}
        onPointerDown={(e) => {
          moved.current = false;
          start.current = { x: e.clientX, y: e.clientY, base: offset, axis: null };
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (!s.axis && Math.hypot(dx, dy) > 8) s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
          if (s.axis !== 'x') return;
          moved.current = true;
          setDragging(true);
          setOffset(Math.max(-width - 24, Math.min(0, s.base + dx)));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={(e) => {
          // A swipe (or tapping an open row) shouldn't follow the row's link.
          if (moved.current || offset !== 0) {
            e.preventDefault();
            e.stopPropagation();
            if (!moved.current) setOffset(0);
          }
          moved.current = false;
        }}
      >
        {children}
      </div>
    </div>
  );
}
