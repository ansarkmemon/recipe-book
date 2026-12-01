import type { Ingredient, Unit } from '../api/types';

const FRACTIONS: [number, string][] = [
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [1 / 2, '½'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
];
const TOLERANCE = 0.01;

function one(n: number): string {
  const whole = Math.floor(n);
  const frac = n - whole;
  if (frac < TOLERANCE) return String(whole);
  if (1 - frac < TOLERANCE) return String(whole + 1);
  const glyph = FRACTIONS.find(([v]) => Math.abs(frac - v) <= TOLERANCE)?.[1];
  if (glyph) return whole > 0 ? `${whole}${glyph}` : glyph;
  return String(Math.round(n * 100) / 100);
}

/** 0.5 → "½", 1.5 → "1½", (2, 3) → "2–3", null → "". */
export function formatQuantity(q: number | null, max: number | null): string {
  if (q === null) return max === null ? '' : one(max);
  return max === null || max === q ? one(q) : `${one(q)}–${one(max)}`;
}

const PLURAL_S = new Set<Unit>(['clove', 'slice', 'piece', 'can', 'package', 'bunch', 'sprig', 'stick']);
const PLURAL_ES = new Set<Unit>(['pinch', 'dash']);

export function formatUnit(unit: Unit | null, q: number | null, max: number | null): string {
  if (!unit) return '';
  const label = unit === 'fl_oz' ? 'fl oz' : unit;
  const amount = max ?? q ?? 0;
  if (amount > 1 && PLURAL_S.has(unit)) return `${label}s`;
  if (amount > 1 && PLURAL_ES.has(unit)) return `${label}es`;
  return label;
}

export function ingredientName(i: Ingredient): string {
  return i.name.trim() ? i.name : i.original_text;
}
