import { PgBoss, type QueueOptions } from 'pg-boss';
import type pg from 'pg';

export const EXTRACT_QUEUE = 'extract-upload';
export const SWEEP_QUEUE = 'sweep-stalled-uploads';

export interface ExtractJobData {
  uploadId: string;
}

/**
 * Starts pg-boss (installing/migrating its schema) and ensures both queues exist.
 * `retryDelaySeconds` is the initial backoff delay; tests pass 0 so retries run immediately.
 * `extractorTimeoutMs` sizes the job expiry so it always outlives one extractor call.
 */
export async function createBoss(
  databaseUrl: string,
  opts: { extractorTimeoutMs: number; retryDelaySeconds?: number },
): Promise<PgBoss> {
  const boss = new PgBoss(databaseUrl);
  // An EventEmitter 'error' with no listener would crash the process.
  boss.on('error', (err) => console.error('pg-boss error', err));
  await boss.start();

  const extractOptions: QueueOptions = {
    retryLimit: 2,
    retryBackoff: true,
    expireInSeconds: Math.ceil(opts.extractorTimeoutMs / 1000) + 60,
    ...(opts.retryDelaySeconds !== undefined ? { retryDelay: opts.retryDelaySeconds } : {}),
  };
  // createQueue is a no-op for an existing queue, so also apply the policy to queues
  // created by an earlier deploy.
  await boss.createQueue(EXTRACT_QUEUE, extractOptions);
  await boss.updateQueue(EXTRACT_QUEUE, extractOptions);
  await boss.createQueue(SWEEP_QUEUE);
  return boss;
}

/**
 * Enqueues extraction for an upload. With `client`, the job insert runs on that connection,
 * so it commits or rolls back with the caller's transaction.
 */
export async function enqueueExtraction(
  boss: PgBoss,
  uploadId: string,
  client?: pg.PoolClient,
): Promise<void> {
  const data: ExtractJobData = { uploadId };
  await boss.send(
    EXTRACT_QUEUE,
    data,
    client ? { db: { executeSql: (text, values) => client.query(text, values) } } : {},
  );
}
