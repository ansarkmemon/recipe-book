import { afterEach, describe, expect, it } from 'vitest';
import { createExtractorClient, type ScreenshotInput } from '../src/extractor/client.js';
import { multipartParts, startFakeExtractor, type FakeExtractor } from './helpers/fake-extractor.js';
import { sampleExtraction } from './helpers/fixtures.js';

const shots: ScreenshotInput[] = [
  { data: Buffer.from('one'), contentType: 'image/png', filename: 'a.png' },
  { data: Buffer.from('two'), contentType: 'image/png', filename: 'b.png' },
];

let fake: FakeExtractor | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

describe('extractor client', () => {
  it('posts multipart files in input order', async () => {
    let method = '';
    let path = '';
    let ctype = '';
    let parts: Array<{ name: string; filename: string }> = [];
    fake = await startFakeExtractor((req, body) => {
      method = req.method ?? '';
      path = req.url ?? '';
      ctype = req.headers['content-type'] ?? '';
      parts = multipartParts(body);
      return { status: 200, json: sampleExtraction };
    });
    const out = await createExtractorClient({ baseUrl: fake.url, timeoutMs: 5000 }).extract(shots);
    expect(out.kind).toBe('success');
    expect(method).toBe('POST');
    expect(path).toBe('/extract');
    expect(ctype).toMatch(/^multipart\/form-data/);
    expect(parts.map((p) => p.filename)).toEqual(['a.png', 'b.png']);
    expect(parts.every((p) => p.name === 'files')).toBe(true);
    expect(fake.calls).toBe(1);
  });

  it('maps 200 valid body to success', async () => {
    fake = await startFakeExtractor(() => ({ status: 200, json: sampleExtraction }));
    const out = await createExtractorClient({ baseUrl: fake.url, timeoutMs: 5000 }).extract(shots);
    expect(out).toEqual({ kind: 'success', extraction: sampleExtraction });
  });

  it('maps 422 no_recipe_found', async () => {
    fake = await startFakeExtractor(() => ({
      status: 422,
      json: { detail: { code: 'no_recipe_found', reason: 'A cat' } },
    }));
    const out = await createExtractorClient({ baseUrl: fake.url, timeoutMs: 5000 }).extract(shots);
    expect(out).toEqual({ kind: 'no_recipe', reason: 'A cat' });
  });

  it('maps non-JSON 200 to permanent', async () => {
    fake = await startFakeExtractor(() => ({ status: 200, raw: 'not json' }));
    const out = await createExtractorClient({ baseUrl: fake.url, timeoutMs: 5000 }).extract(shots);
    expect(out).toEqual({ kind: 'permanent', code: 'invalid_extractor_response' });
  });

  it('maps slow response to extractor_timeout', async () => {
    fake = await startFakeExtractor(() => ({ status: 200, json: sampleExtraction, delayMs: 1000 }));
    const out = await createExtractorClient({ baseUrl: fake.url, timeoutMs: 100 }).extract(shots);
    expect(out).toEqual({ kind: 'transient', code: 'extractor_timeout' });
  });

  it('maps connection refused to extractor_unreachable', async () => {
    const out = await createExtractorClient({ baseUrl: 'http://127.0.0.1:1', timeoutMs: 5000 }).extract(shots);
    expect(out).toEqual({ kind: 'transient', code: 'extractor_unreachable' });
  });
});
