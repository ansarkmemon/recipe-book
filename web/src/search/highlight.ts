const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function highlightParts(text: string, q: string): { text: string; match: boolean }[] {
  const words = q.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [{ text, match: false }];
  // Longest first so "garlic butter" beats "garlic" in the alternation.
  const re = new RegExp(`(${words.sort((a, b) => b.length - a.length).map(escape).join('|')})`, 'gi');
  const lower = new Set(words.map((w) => w.toLowerCase()));
  return text
    .split(re)
    .filter((part) => part !== '')
    .map((part) => ({ text: part, match: lower.has(part.toLowerCase()) }));
}
