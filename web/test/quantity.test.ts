import { formatQuantity, formatUnit, ingredientName } from '../src/format/quantity';

test('formatQuantity', () => {
  expect(formatQuantity(0.5, null)).toBe('½');
  expect(formatQuantity(0.333, null)).toBe('⅓');
  expect(formatQuantity(0.667, null)).toBe('⅔');
  expect(formatQuantity(0.125, null)).toBe('⅛');
  expect(formatQuantity(1.5, null)).toBe('1½');
  expect(formatQuantity(2.25, null)).toBe('2¼');
  expect(formatQuantity(0.75, null)).toBe('¾');
  expect(formatQuantity(8, null)).toBe('8');
  expect(formatQuantity(0.2, null)).toBe('0.2');
  expect(formatQuantity(1.255, null)).toBe('1¼'); // within ±0.01 of ¼
  expect(formatQuantity(1.4567, null)).toBe('1.46');
  expect(formatQuantity(2, 3)).toBe('2–3');
  expect(formatQuantity(0.5, 1)).toBe('½–1');
  expect(formatQuantity(null, null)).toBe('');
  expect(formatQuantity(null, 3)).toBe('3');
});

test('formatUnit plurals and fl_oz', () => {
  expect(formatUnit('clove', 8, null)).toBe('cloves');
  expect(formatUnit('clove', 1, null)).toBe('clove');
  expect(formatUnit('clove', 1, 2)).toBe('cloves');
  expect(formatUnit('pinch', 2, null)).toBe('pinches');
  expect(formatUnit('dash', 3, null)).toBe('dashes');
  expect(formatUnit('tbsp', 4, null)).toBe('tbsp');
  expect(formatUnit('fl_oz', 2, null)).toBe('fl oz');
  expect(formatUnit('can', 0.5, null)).toBe('can');
  expect(formatUnit(null, 2, null)).toBe('');
});

test('ingredientName falls back to original_text when name is empty', () => {
  const base = { quantity: null, quantity_max: null, unit: null, preparation: null };
  expect(ingredientName({ ...base, name: 'garlic', original_text: '8 cloves garlic' })).toBe('garlic');
  expect(ingredientName({ ...base, name: ' ', original_text: 'a splash of milk' })).toBe('a splash of milk');
});
