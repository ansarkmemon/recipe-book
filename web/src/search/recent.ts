const KEY = 'recentSearches';
const MAX = 5;

export function loadRecent(storage: Storage): string[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function pushRecent(storage: Storage, q: string): string[] {
  const query = q.trim();
  const current = loadRecent(storage);
  if (!query) return current;
  const next = [query, ...current.filter((x) => x.toLowerCase() !== query.toLowerCase())].slice(0, MAX);
  try {
    storage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: recent searches are a convenience.
  }
  return next;
}
