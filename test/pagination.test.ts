import { expect, test } from 'vitest';
import { AppError } from '../src/http/errors.js';
import { decodeCursor, encodeCursor, isInvalidDatetime, parseLimit } from '../src/pagination.js';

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
  ['bad timezone text', b64(JSON.stringify({ createdAt: '2024-01-01 00:00 Foo/Bar', id: ID }))],
  ['non-timestamp createdAt', b64(JSON.stringify({ createdAt: 'nonsense', id: ID }))],
])('decodeCursor rejects %s', (_n, s) => invalidCursor(s));

test('parseLimit', () => {
  expect(parseLimit(undefined)).toBe(20);
  expect(parseLimit('500')).toBe(100);
  expect(parseLimit('0')).toBe(1);
  expect(parseLimit('15')).toBe(15);
  expect(() => parseLimit('abc')).toThrow(AppError);
  expect(() => parseLimit('abc')).toThrow(expect.objectContaining({ code: 'validation_error' }));
});

test('decodeCursor accepts timestamptz text with offsets', () => {
  for (const createdAt of ['2026-01-02 03:04:05+00', '2026-01-02 03:04:05.1+05:30', '2026-01-02 03:04:05.123456-08']) {
    expect(decodeCursor(encodeCursor({ createdAt, id: ID }))).toEqual({ createdAt, id: ID });
  }
});

test('isInvalidDatetime treats any SQLSTATE class 22 (also on cause) as invalid', () => {
  expect(isInvalidDatetime({ code: '22023' })).toBe(true);
  expect(isInvalidDatetime({ cause: { code: '22007' } })).toBe(true);
  expect(isInvalidDatetime({ code: '23505' })).toBe(false);
  expect(isInvalidDatetime(new Error('x'))).toBe(false);
  expect(isInvalidDatetime(null)).toBe(false);
});
