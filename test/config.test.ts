import { describe, expect, test } from 'vitest';
import { loadConfig } from '../src/config.js';

const base = {
  DATABASE_URL: 'postgres://x',
  EXTRACTOR_URL: 'http://e:8000',
  S3_ENDPOINT: 'http://minio:9000',
  S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
  S3_BUCKET: 'b',
  S3_ACCESS_KEY_ID: 'k',
  S3_SECRET_ACCESS_KEY: 's',
  S3_REGION: 'us-east-1',
};

describe('loadConfig', () => {
  test('applies defaults', () => {
    const c = loadConfig(base);
    expect(c.port).toBe(3000);
    expect(c.maxScreenshots).toBe(5);
    expect(c.maxScreenshotBytes).toBe(10485760);
    expect(c.extractorTimeoutMs).toBe(120000);
  });

  test('maps env vars to config shape', () => {
    const c = loadConfig(base);
    expect(c.databaseUrl).toBe('postgres://x');
    expect(c.extractorUrl).toBe('http://e:8000');
    expect(c.s3).toEqual({
      endpoint: 'http://minio:9000',
      publicEndpoint: 'http://localhost:9000',
      bucket: 'b',
      accessKeyId: 'k',
      secretAccessKey: 's',
      region: 'us-east-1',
    });
  });

  test('rejects missing EXTRACTOR_URL', () => {
    const { EXTRACTOR_URL: _omit, ...rest } = base;
    expect(() => loadConfig(rest)).toThrow();
  });

  test('parses numeric overrides', () => {
    expect(loadConfig({ ...base, MAX_SCREENSHOTS: '3' }).maxScreenshots).toBe(3);
  });
});
