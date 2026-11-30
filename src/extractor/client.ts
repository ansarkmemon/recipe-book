import { classifyExtractorResponse, type ExtractorOutcome } from './outcome.js';

export interface ScreenshotInput {
  data: Buffer;
  contentType: string;
  filename: string;
}

export interface ExtractorClient {
  extract(screenshots: ScreenshotInput[]): Promise<ExtractorOutcome>;
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
}

export function createExtractorClient(opts: { baseUrl: string; timeoutMs: number }): ExtractorClient {
  const endpoint = `${opts.baseUrl.replace(/\/+$/, '')}/extract`;

  return {
    async extract(screenshots) {
      try {
        const form = new FormData();
        for (const s of screenshots) {
          form.append('files', new Blob([new Uint8Array(s.data)], { type: s.contentType }), s.filename);
        }

        const res = await fetch(endpoint, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(opts.timeoutMs),
        });
        const text = await res.text();
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
        return classifyExtractorResponse(res.status, body);
      } catch (err) {
        return { kind: 'transient', code: isTimeout(err) ? 'extractor_timeout' : 'extractor_unreachable' };
      }
    },
  };
}
