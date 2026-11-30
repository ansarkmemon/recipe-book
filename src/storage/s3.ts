import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Config } from '../config.js';
import type { ScreenshotStorage } from './storage.js';

const PRESIGN_EXPIRY_SECONDS = 900;

export function createS3Storage(s3: Config['s3']): ScreenshotStorage {
  const make = (endpoint: string) =>
    new S3Client({
      endpoint,
      region: s3.region,
      forcePathStyle: true,
      credentials: { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey },
    });
  const client = make(s3.endpoint);
  // Signs URLs against the browser-reachable host; never used for I/O.
  const signer = make(s3.publicEndpoint);
  const Bucket = s3.bucket;

  return {
    async put(key, data, contentType) {
      await client.send(
        new PutObjectCommand({ Bucket, Key: key, Body: data, ContentType: contentType }),
      );
    },
    async get(key) {
      const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      return Buffer.from(await res.Body!.transformToByteArray());
    },
    async delete(keys) {
      if (keys.length === 0) return;
      await client.send(
        new DeleteObjectsCommand({
          Bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
        }),
      );
    },
    async presignGet(key) {
      return getSignedUrl(signer, new GetObjectCommand({ Bucket, Key: key }), {
        expiresIn: PRESIGN_EXPIRY_SECONDS,
      });
    },
    async ensureBucket() {
      try {
        await client.send(new HeadBucketCommand({ Bucket }));
      } catch (headErr) {
        const head = headErr as { name?: string; $metadata?: { httpStatusCode?: number } };
        if (head.name !== 'NotFound' && head.$metadata?.httpStatusCode !== 404) throw headErr;
        try {
          await client.send(new CreateBucketCommand({ Bucket }));
        } catch (err) {
          const name = (err as { name?: string }).name;
          if (name !== 'BucketAlreadyOwnedByYou' && name !== 'BucketAlreadyExists') throw err;
        }
      }
    },
  };
}
