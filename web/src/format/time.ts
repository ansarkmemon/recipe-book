export function formatMinutes(min: number | null): string | null {
  if (min === null) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function recipeTitle(title: string | null): { text: string; untitled: boolean } {
  const t = title?.trim();
  return t ? { text: t, untitled: false } : { text: 'Untitled recipe', untitled: true };
}

/** "4" → "Serves 4"; free text like "12 cookies" is shown as-is. */
export function formatServings(servings: string | null): string | null {
  const s = servings?.trim();
  if (!s) return null;
  return /^\d+([–-]\d+)?$/.test(s) ? `Serves ${s}` : s;
}
