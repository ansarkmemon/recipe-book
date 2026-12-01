const GLYPHS: Record<string, number> = { '⅛': 1 / 8, '¼': 1 / 4, '⅓': 1 / 3, '½': 1 / 2, '⅔': 2 / 3, '¾': 3 / 4 };
const GLYPH_CLASS = `[${Object.keys(GLYPHS).join('')}]`;

const round = (n: number) => Math.round(n * 10_000) / 10_000;

function single(s: string): number | null {
  const t = s.trim();
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^\d+(\.\d+)?$/))) return Number(t);
  if ((m = t.match(/^(\d+)\/(\d+)$/))) return Number(m[2]) === 0 ? null : round(Number(m[1]) / Number(m[2]));
  if ((m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return Number(m[3]) === 0 ? null : round(Number(m[1]) + Number(m[2]) / Number(m[3]));
  if ((m = t.match(new RegExp(`^(\\d+)?\\s*(${GLYPH_CLASS})$`)))) return round(Number(m[1] ?? 0) + GLYPHS[m[2]!]!);
  return null;
}

/** "", "2", "1.5", "1/2", "1 1/2", "1½", "2-3" / "2–3". Returns null when unparseable. */
export function parseQuantity(s: string): { quantity: number | null; max: number | null } | null {
  const t = s.trim();
  if (!t) return { quantity: null, max: null };
  const parts = t.split(/\s*[-–]\s*/);
  if (parts.length === 1) {
    const q = single(t);
    return q === null ? null : { quantity: q, max: null };
  }
  if (parts.length !== 2) return null;
  const lo = single(parts[0]!);
  const hi = single(parts[1]!);
  if (lo === null || hi === null || hi < lo) return null;
  return { quantity: lo, max: hi };
}
