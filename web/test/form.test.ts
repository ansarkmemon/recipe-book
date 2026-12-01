import type { RecipeDetail } from '../src/api/types';
import { formToUpdate, recipeToForm, type RecipeForm } from '../src/edit/form';
import { parseQuantity } from '../src/edit/parseQuantity';
import { detail } from './utils';

function body(r: RecipeDetail) {
  return {
    title: r.title, description: r.description, servings: r.servings,
    prep_minutes: r.prepMinutes, cook_minutes: r.cookMinutes, total_minutes: r.totalMinutes,
    source: r.source, ingredient_groups: r.ingredientGroups, steps: r.steps, notes: r.notes, private: r.private,
  };
}

const ok = (f: RecipeForm) => {
  const res = formToUpdate(f);
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  return res.body;
};

test('recipeToForm → formToUpdate round-trips an unedited recipe to an equal PUT body', () => {
  const r = detail({
    ingredientGroups: [
      { name: 'Sauce', ingredients: [
        { quantity: 0.33, quantity_max: null, unit: 'cup', name: 'stock', preparation: null, original_text: '1/3 cup stock' },
        { quantity: 2, quantity_max: 3, unit: 'clove', name: 'garlic', preparation: 'minced', original_text: '2-3 cloves garlic, minced' },
        { quantity: null, quantity_max: null, unit: null, name: '', preparation: null, original_text: 'a splash of milk' },
      ] },
      { name: null, ingredients: [{ quantity: 1, quantity_max: null, unit: null, name: 'lemon', preparation: 'juiced', original_text: '1 lemon, juiced' }] },
    ],
  });
  expect(ok(recipeToForm(r))).toEqual(body(r));
});

test('steps and notes are plain strings in the body (no objects)', () => {
  const b = ok(recipeToForm(detail()));
  expect(b.steps.every((s) => typeof s === 'string')).toBe(true);
  expect(b.notes.every((s) => typeof s === 'string')).toBe(true);
});

test('blank steps, notes and empty ingredients are dropped; empty strings become null', () => {
  const f = recipeToForm(detail());
  f.title = '  ';
  f.description = '';
  f.source = '';
  f.servings = '';
  f.prepMinutes = '';
  f.steps.push({ key: 'x', text: '   ' });
  f.notes.push({ key: 'y', text: '' });
  f.groups[0]!.ingredients.push({ key: 'z', quantity: '', unit: '', name: '  ', preparation: '', source: null });
  f.groups.push({ key: 'g', name: '', ingredients: [] });
  const b = ok(f);
  expect(b).toMatchObject({ title: null, description: null, source: null, servings: null, prep_minutes: null });
  expect(b.steps).toHaveLength(3);
  expect(b.notes).toHaveLength(1);
  expect(b.ingredient_groups).toHaveLength(1);
  expect(b.ingredient_groups[0]!.ingredients).toHaveLength(2);
});

test('invalid minutes or quantity returns field errors and no body', () => {
  const f = recipeToForm(detail());
  f.cookMinutes = '20.5';
  f.totalMinutes = 'soon';
  f.groups[0]!.ingredients[0]!.quantity = 'a few';
  const res = formToUpdate(f);
  expect(res.ok).toBe(false);
  if (res.ok) return;
  expect(res.errors).toEqual({
    cookMinutes: 'Enter whole minutes',
    totalMinutes: 'Enter whole minutes',
    'groups.0.ingredients.0.quantity': 'Enter a number like 2, 1/2 or 2-3',
  });
});

test('original_text kept when unchanged, rebuilt when edited, built for new ingredients', () => {
  const f = recipeToForm(detail());
  const [thighs, salt] = f.groups[0]!.ingredients;
  salt!.quantity = '2';
  f.groups[0]!.ingredients.push({ key: 'n', quantity: '1½', unit: 'tbsp', name: 'butter', preparation: 'cubed', source: null });
  f.groups[0]!.ingredients.push({ key: 'm', quantity: '', unit: '', name: 'parsley', preparation: '', source: null });
  const ings = ok(f).ingredient_groups[0]!.ingredients;
  expect(thighs).toBeDefined();
  expect(ings[0]!.original_text).toBe('8 chicken thighs, bone-in, skin-on');
  expect(ings[1]).toMatchObject({ quantity: 2, unit: 'tsp', original_text: '2 tsp kosher salt' });
  expect(ings[2]).toMatchObject({ quantity: 1.5, quantity_max: null, unit: 'tbsp', name: 'butter', preparation: 'cubed', original_text: '1½ tbsp butter, cubed' });
  expect(ings[3]).toMatchObject({ quantity: null, unit: null, preparation: null, original_text: 'parsley' });
});

test('parseQuantity', () => {
  expect(parseQuantity('')).toEqual({ quantity: null, max: null });
  expect(parseQuantity('2')).toEqual({ quantity: 2, max: null });
  expect(parseQuantity(' 1.5 ')).toEqual({ quantity: 1.5, max: null });
  expect(parseQuantity('1/2')).toEqual({ quantity: 0.5, max: null });
  expect(parseQuantity('1 1/2')).toEqual({ quantity: 1.5, max: null });
  expect(parseQuantity('1½')).toEqual({ quantity: 1.5, max: null });
  expect(parseQuantity('¾')).toEqual({ quantity: 0.75, max: null });
  expect(parseQuantity('2-3')).toEqual({ quantity: 2, max: 3 });
  expect(parseQuantity('2 – 3')).toEqual({ quantity: 2, max: 3 });
  expect(parseQuantity('abc')).toBeNull();
  expect(parseQuantity('1/0')).toBeNull();
  expect(parseQuantity('3-2')).toBeNull();
});
