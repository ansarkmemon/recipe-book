import { sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { EXTRACT_QUEUE } from '../jobs/queue.js';

/**
 * Marks uploads stuck in pending/processing for over 15 minutes as failed; returns how many.
 * Uploads whose extract job is still live (queued, waiting to retry, or running) are skipped:
 * they are backlogged, not stalled.
 */
export async function sweepStalledUploads(db: Db, now: Date = new Date()): Promise<number> {
  const result = await db.execute(sql`
    UPDATE uploads
    SET status = 'failed', failure_code = 'stalled', updated_at = now()
    WHERE status IN ('pending', 'processing')
      AND updated_at < ${now.toISOString()}::timestamptz - interval '15 minutes'
      AND NOT EXISTS (
        SELECT 1 FROM pgboss.job j
        WHERE j.name = ${EXTRACT_QUEUE}
          AND j.data->>'uploadId' = uploads.id::text
          AND j.state IN ('created', 'retry', 'active')
      )
    RETURNING id
  `);
  return result.rows.length;
}
