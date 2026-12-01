import { formatMinutes, formatServings, recipeTitle } from '../src/format/time';

test('formatMinutes', () => {
  expect(formatMinutes(35)).toBe('35 min');
  expect(formatMinutes(60)).toBe('1 h');
  expect(formatMinutes(90)).toBe('1 h 30 min');
  expect(formatMinutes(0)).toBe('0 min');
  expect(formatMinutes(null)).toBeNull();
});

test('recipeTitle marks null and blank titles as untitled', () => {
  expect(recipeTitle('Shakshuka')).toEqual({ text: 'Shakshuka', untitled: false });
  expect(recipeTitle(null)).toEqual({ text: 'Untitled recipe', untitled: true });
  expect(recipeTitle('  ')).toEqual({ text: 'Untitled recipe', untitled: true });
});

test('formatServings prefixes plain numbers with Serves', () => {
  expect(formatServings('4')).toBe('Serves 4');
  expect(formatServings('4-6')).toBe('Serves 4-6');
  expect(formatServings('12 cookies')).toBe('12 cookies');
  expect(formatServings(null)).toBeNull();
});
