import { z } from 'zod';
import { AppError } from './http/errors.js';

/** Opaque keyset cursor. `createdAt` is the full-precision Postgres timestamptz text. */
export interface Cursor {
  createdAt: string;
  id: string;
  rank?: number;
}

// Postgres timestamptz::text output, e.g. '2026-01-02 03:04:05.123456+00' or '...-05:30'.
const TIMESTAMPTZ_TEXT = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;

const cursorSchema = z.object({
  createdAt: z.string().regex(TIMESTAMPTZ_TEXT),
  id: z.uuid(),
  rank: z.number().optional(),
});

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify(c)).toString('base64url');
}

export function decodeCursor(s: string): Cursor {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(s, 'base64url').toString('utf8')));
  } catch {
    throw new AppError(400, 'invalid_cursor', 'Invalid cursor');
  }
}

export function parseLimit(raw: unknown): number {
  if (raw === undefined) return DEFAULT_LIMIT;
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isInteger(n)) {
    throw new AppError(400, 'validation_error', 'limit must be an integer');
  }
  return Math.min(MAX_LIMIT, Math.max(1, n));
}

/** True for any Postgres data exception (SQLSTATE class 22), e.g. a cursor timestamp Postgres rejects. */
export function isInvalidDatetime(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  const code = e.cause?.code ?? e.code;
  return typeof code === 'string' && code.startsWith('22');
}
