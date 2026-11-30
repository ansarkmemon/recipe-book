import type { Config } from '../../src/config.js';

const env = process.env;

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    databaseUrl:
      env.TEST_DATABASE_URL ??
      'postgres://recipe_book:recipe_book@localhost:5433/recipe_book_test',
    extractorUrl: env.TEST_EXTRACTOR_URL ?? 'http://localhost:8000',
    s3: {
      endpoint: env.TEST_S3_ENDPOINT ?? 'http://localhost:8333',
      publicEndpoint: env.TEST_S3_PUBLIC_ENDPOINT ?? 'http://localhost:8333',
      bucket: env.TEST_S3_BUCKET ?? 'recipe-book-test',
      accessKeyId: env.TEST_S3_ACCESS_KEY_ID ?? 'dev',
      secretAccessKey: env.TEST_S3_SECRET_ACCESS_KEY ?? 'dev',
      region: env.TEST_S3_REGION ?? 'us-east-1',
    },
    port: 3000,
    maxScreenshots: 5,
    maxScreenshotBytes: 10485760,
    extractorTimeoutMs: 120000,
    ...overrides,
  };
}
