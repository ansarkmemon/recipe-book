import { expect, test } from 'vitest';
import { AppError } from '../src/http/errors.js';
import { decodeCursor, encodeCursor, parseLimit } from '../src/pagination.js';

const ID = '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b';

function b64(s: string): string {
  return Buffer.from(s).toString('base64url');
}

function invalidCursor(s: string) {
  try {
    decodeCursor(s);
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ statusCode: 400, code: 'invalid_cursor' });
    return;
  }
  throw new Error('expected decodeCursor to throw');
}

test('cursor round-trips with and without rank', () => {
  const c = { createdAt: '2026-01-02 03:04:05.123456+00', id: ID };
  expect(decodeCursor(encodeCursor(c))).toEqual(c);
  expect(decodeCursor(encodeCursor({ ...c, rank: 0.5 }))).toEqual({ ...c, rank: 0.5 });
});

test.each([
  ['garbage', 'garbage'],
  ['wrong shape', b64('{"x":1}')],
  ['non-uuid id', b64(JSON.stringify({ createdAt: 'x', id: 'nope' }))],
  ['non-string createdAt', b64(JSON.stringify({ createdAt: 5, id: ID }))],
  ['non-number rank', b64(JSON.stringify({ createdAt: 'x', id: ID, rank: 'hi' }))],
  ['not an object', b64('[]')],
])('decodeCursor rejects %s', (_n, s) => invalidCursor(s));

test('parseLimit', () => {
  expect(parseLimit(undefined)).toBe(20);
  expect(parseLimit('500')).toBe(100);
  expect(parseLimit('0')).toBe(1);
  expect(parseLimit('15')).toBe(15);
  expect(() => parseLimit('abc')).toThrow(AppError);
  expect(() => parseLimit('abc')).toThrow(expect.objectContaining({ code: 'validation_error' }));
});
