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

import { failureMessage } from '../src/format/failure';
import { relativeTime } from '../src/format/relative';

test('failureMessage maps known codes and falls back', () => {
  expect(failureMessage('extractor_timeout')).toBe('Extraction took too long');
  expect(failureMessage('extractor_unreachable')).toBe("The extractor wasn't reachable");
  expect(failureMessage('stalled')).toBe('Extraction stopped unexpectedly');
  expect(failureMessage('invalid_extractor_response')).toBe('The extractor returned something unreadable');
  expect(failureMessage('extractor_error_422')).toBe('Extraction failed');
  expect(failureMessage(null)).toBe('Extraction failed');
});

test('relativeTime boundaries', () => {
  const now = new Date(2026, 11, 1, 15, 0, 0).getTime();
  const at = (d: Date) => d.toISOString();
  expect(relativeTime(at(new Date(now - 59_000)), now)).toBe('Just now');
  expect(relativeTime(at(new Date(now - 4 * 60_000)), now)).toBe('4 min ago');
  expect(relativeTime(at(new Date(now - 59 * 60_000)), now)).toBe('59 min ago');
  expect(relativeTime(at(new Date(now - 60 * 60_000)), now)).toBe('1 h ago');
  expect(relativeTime(at(new Date(2026, 11, 1, 0, 30)), now)).toBe('14 h ago');
  expect(relativeTime(at(new Date(2026, 10, 30, 23, 0)), now)).toBe('Yesterday');
  expect(relativeTime(at(new Date(2026, 10, 12, 9, 0)), now)).toBe('12 Nov');
  expect(relativeTime(at(new Date(now + 5_000)), now)).toBe('Just now');
});
