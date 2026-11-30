import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../src/storage/storage.js';
import { createS3Storage } from '../src/storage/s3.js';
import { PNG } from './helpers/fixtures.js';
import { testConfig } from './helpers/config.js';

const s3 = testConfig().s3;
const storage = createS3Storage(s3);
const created: string[] = [];
const unique = () => {
  const key = `test/${Date.now()}-${Math.random().toString(36).slice(2)}.png`;
  created.push(key);
  return key;
};

describe('S3 storage', () => {
  beforeAll(async () => {
    await storage.ensureBucket();
  });

  afterAll(async () => {
    await storage.delete(created);
  });

  it('ensureBucket is idempotent', async () => {
    await storage.ensureBucket();
    await storage.ensureBucket();
  });

  it('put then get round-trips bytes', async () => {
    const key = unique();
    await storage.put(key, PNG, 'image/png');
    expect((await storage.get(key)).equals(PNG)).toBe(true);
  });

  it('presignGet returns a working public URL', async () => {
    const key = unique();
    await storage.put(key, PNG, 'image/png');
    const url = await storage.presignGet(key);
    expect(url.startsWith(s3.publicEndpoint)).toBe(true);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it('delete removes objects so get rejects', async () => {
    const key = unique();
    await storage.put(key, PNG, 'image/png');
    await storage.delete([key]);
    await expect(storage.get(key)).rejects.toMatchObject({ name: 'NoSuchKey' });
  });

  it('delete with no keys is a no-op', async () => {
    await storage.delete([]);
  });
});

describe('memory storage', () => {
  it('stores, lists keys, deletes and rejects on missing key', async () => {
    const mem = createMemoryStorage();
    await mem.ensureBucket();
    await mem.put('a', PNG, 'image/png');
    expect(mem.keys()).toEqual(['a']);
    expect((await mem.get('a')).equals(PNG)).toBe(true);
    expect(await mem.presignGet('a')).toBe('memory://a');
    await mem.delete(['a']);
    expect(mem.keys()).toEqual([]);
    await expect(mem.get('a')).rejects.toThrow();
  });
});
