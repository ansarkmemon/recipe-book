import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  EXTRACTOR_URL: z.string().min(1),
  S3_ENDPOINT: z.string().min(1),
  S3_PUBLIC_ENDPOINT: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_REGION: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  MAX_SCREENSHOTS: z.coerce.number().int().positive().default(5),
  MAX_SCREENSHOT_BYTES: z.coerce.number().int().positive().default(10485760),
  EXTRACTOR_TIMEOUT_MS: z.coerce.number().int().positive().default(120000),
});

export interface Config {
  databaseUrl: string;
  extractorUrl: string;
  s3: {
    endpoint: string;
    publicEndpoint: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    region: string;
  };
  port: number;
  maxScreenshots: number;
  maxScreenshotBytes: number;
  extractorTimeoutMs: number;
}

/** Parses environment variables into a Config. Throws ZodError when invalid. */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const e = envSchema.parse(env);
  return {
    databaseUrl: e.DATABASE_URL,
    extractorUrl: e.EXTRACTOR_URL,
    s3: {
      endpoint: e.S3_ENDPOINT,
      publicEndpoint: e.S3_PUBLIC_ENDPOINT,
      bucket: e.S3_BUCKET,
      accessKeyId: e.S3_ACCESS_KEY_ID,
      secretAccessKey: e.S3_SECRET_ACCESS_KEY,
      region: e.S3_REGION,
    },
    port: e.PORT,
    maxScreenshots: e.MAX_SCREENSHOTS,
    maxScreenshotBytes: e.MAX_SCREENSHOT_BYTES,
    extractorTimeoutMs: e.EXTRACTOR_TIMEOUT_MS,
  };
}
