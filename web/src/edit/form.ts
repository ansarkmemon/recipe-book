import type { Ingredient, IngredientGroup, RecipeDetail, RecipeUpdate, Unit } from '../api/types';
import { RecipeUpdateSchema } from '../api/types';
import { formatQuantity, formatUnit } from '../format/quantity';
import { parseQuantity } from './parseQuantity';

export interface ListItem {
  key: string;
  text: string;
}

export interface IngredientForm {
  key: string;
  quantity: string;
  unit: Unit | '';
  name: string;
  preparation: string;
  /** The ingredient as loaded, so untouched rows round-trip exactly (numbers and original_text). */
  source: { ingredient: Ingredient; quantityText: string } | null;
}

export interface GroupForm {
  key: string;
  name: string;
  ingredients: IngredientForm[];
}

export interface RecipeForm {
  title: string;
  description: string;
  servings: string;
  prepMinutes: string;
  cookMinutes: string;
  totalMinutes: string;
  source: string;
  groups: GroupForm[];
  steps: ListItem[];
  notes: ListItem[];
  private: boolean;
}

let seq = 0;
export const newKey = (prefix: string) => `${prefix}-${++seq}`;

export const emptyIngredient = (): IngredientForm => ({
  key: newKey('ing'),
  quantity: '',
  unit: '',
  name: '',
  preparation: '',
  source: null,
});

const minutesText = (m: number | null) => (m === null ? '' : String(m));

export function recipeToForm(r: RecipeDetail): RecipeForm {
  return {
    title: r.title ?? '',
    description: r.description ?? '',
    servings: r.servings ?? '',
    prepMinutes: minutesText(r.prepMinutes),
    cookMinutes: minutesText(r.cookMinutes),
    totalMinutes: minutesText(r.totalMinutes),
    source: r.source ?? '',
    groups: r.ingredientGroups.map((g) => ({
      key: newKey('grp'),
      name: g.name ?? '',
      ingredients: g.ingredients.map((i) => {
        const quantityText = formatQuantity(i.quantity, i.quantity_max);
        return {
          key: newKey('ing'),
          quantity: quantityText,
          unit: i.unit ?? '',
          name: i.name,
          preparation: i.preparation ?? '',
          source: { ingredient: i, quantityText },
        };
      }),
    })),
    steps: r.steps.map((text) => ({ key: newKey('step'), text })),
    notes: r.notes.map((text) => ({ key: newKey('note'), text })),
    private: r.private,
  };
}

const orNull = (s: string) => (s.trim() ? s.trim() : null);

function unchanged(i: IngredientForm): boolean {
  const s = i.source;
  if (!s) return false;
  return (
    i.quantity === s.quantityText &&
    i.unit === (s.ingredient.unit ?? '') &&
    i.name === s.ingredient.name &&
    i.preparation === (s.ingredient.preparation ?? '')
  );
}

function buildOriginalText(qty: string, unit: string, name: string, prep: string | null): string {
  const head = [qty, unit, name].filter(Boolean).join(' ');
  return prep ? `${head}, ${prep}` : head;
}

export type FormErrors = Record<string, string>;

export function formToUpdate(f: RecipeForm): { ok: true; body: RecipeUpdate } | { ok: false; errors: FormErrors } {
  const errors: FormErrors = {};

  const minutes = (field: 'prepMinutes' | 'cookMinutes' | 'totalMinutes'): number | null => {
    const t = f[field].trim();
    if (!t) return null;
    if (!/^\d+$/.test(t)) {
      errors[field] = 'Enter whole minutes';
      return null;
    }
    return Number(t);
  };

  const groups: IngredientGroup[] = [];
  f.groups.forEach((g, gi) => {
    const ingredients: Ingredient[] = [];
    g.ingredients.forEach((i, ii) => {
      const hasContent = i.name.trim() || i.quantity.trim() || i.source?.ingredient.original_text.trim();
      if (!hasContent) return;
      if (unchanged(i)) {
        ingredients.push(i.source!.ingredient);
        return;
      }
      const parsed =
        i.source && i.quantity === i.source.quantityText
          ? { quantity: i.source.ingredient.quantity, max: i.source.ingredient.quantity_max }
          : parseQuantity(i.quantity);
      if (!parsed) {
        errors[`groups.${gi}.ingredients.${ii}.quantity`] = 'Enter a number like 2, 1/2 or 2-3';
        return;
      }
      const unit = i.unit === '' ? null : i.unit;
      const name = i.name.trim();
      const preparation = orNull(i.preparation);
      ingredients.push({
        quantity: parsed.quantity,
        quantity_max: parsed.max,
        unit,
        name,
        preparation,
        original_text:
          name || !i.source
            ? buildOriginalText(i.quantity.trim(), formatUnit(unit, parsed.quantity, parsed.max), name, preparation)
            : i.source.ingredient.original_text,
      });
    });
    // A group with no ingredients left is dropped, even if it still has a name.
    if (ingredients.length > 0) groups.push({ name: orNull(g.name), ingredients });
  });

  const body = {
    title: orNull(f.title),
    description: orNull(f.description),
    servings: orNull(f.servings),
    prep_minutes: minutes('prepMinutes'),
    cook_minutes: minutes('cookMinutes'),
    total_minutes: minutes('totalMinutes'),
    source: orNull(f.source),
    ingredient_groups: groups,
    steps: f.steps.map((s) => s.text.trim()).filter(Boolean),
    notes: f.notes.map((s) => s.text.trim()).filter(Boolean),
    private: f.private,
  };

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  const parsed = RecipeUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, errors: { form: parsed.error.issues.map((i) => i.message).join('; ') } };
  }
  return { ok: true, body: parsed.data };
}
