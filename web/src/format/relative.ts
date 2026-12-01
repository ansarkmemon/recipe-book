const MIN = 60_000;
const HOUR = 60 * MIN;

const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** "Just now", "4 min ago", "1 h ago" (today), "Yesterday", then "12 Nov". */
export function relativeTime(iso: string, now: number): string {
  const t = new Date(iso).getTime();
  const diff = now - t;
  if (diff < MIN) return 'Just now';
  if (diff < HOUR) return `${Math.floor(diff / MIN)} min ago`;
  const today = startOfDay(now);
  if (t >= today) return `${Math.floor(diff / HOUR)} h ago`;
  if (t >= today - 24 * HOUR) return 'Yesterday';
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
