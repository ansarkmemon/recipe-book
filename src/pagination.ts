import { z } from 'zod';
import { AppError } from './http/errors.js';

/** Opaque keyset cursor. `createdAt` is the full-precision Postgres timestamptz text. */
export interface Cursor {
  createdAt: string;
  id: string;
  rank?: number;
}

const cursorSchema = z.object({
  createdAt: z.string(),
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
