import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';

/** Marks uploads stuck in pending/processing for over 15 minutes as failed; returns how many. */
export async function sweepStalledUploads(db: Db, now: Date = new Date()): Promise<number> {
  const result = await db.execute(sql`
    UPDATE uploads
    SET status = 'failed', failure_code = 'stalled', updated_at = now()
    WHERE status IN ('pending', 'processing')
      AND updated_at < ${now.toISOString()}::timestamptz - interval '15 minutes'
    RETURNING id
  `);
  return result.rows.length;
}
