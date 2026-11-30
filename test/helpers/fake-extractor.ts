import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeResponse {
  status: number;
  json?: unknown;
  raw?: string;
  delayMs?: number;
}

export interface FakeExtractor {
  url: string;
  close(): Promise<void>;
  readonly calls: number;
}

export function startFakeExtractor(
  handler: (req: http.IncomingMessage, body: Buffer) => FakeResponse,
): Promise<FakeExtractor> {
  let calls = 0;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      calls += 1;
      const out = handler(req, Buffer.concat(chunks));
      const send = () => {
        if (res.destroyed) return;
        if (out.raw !== undefined) {
          res.writeHead(out.status, { 'content-type': 'text/plain' });
          res.end(out.raw);
        } else {
          res.writeHead(out.status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(out.json ?? null));
        }
      };
      if (out.delayMs) setTimeout(send, out.delayMs);
      else send();
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        get calls() {
          return calls;
        },
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

export function multipartParts(body: Buffer): Array<{ name: string; filename: string }> {
  return [...body.toString('latin1').matchAll(/name="([^"]*)"; filename="([^"]*)"/g)].map((m) => ({
    name: m[1]!,
    filename: m[2]!,
  }));
}

export function multipartFilenames(body: Buffer): string[] {
  return multipartParts(body).map((p) => p.filename);
}
