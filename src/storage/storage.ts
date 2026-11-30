export interface ScreenshotStorage {
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(keys: string[]): Promise<void>;
  /** URL valid for 15 minutes. */
  presignGet(key: string): Promise<string>;
  ensureBucket(): Promise<void>;
}

export function createMemoryStorage(): ScreenshotStorage & { keys(): string[] } {
  const objects = new Map<string, Buffer>();
  return {
    async put(key, data) {
      objects.set(key, Buffer.from(data));
    },
    async get(key) {
      const data = objects.get(key);
      if (!data) throw new Error(`NoSuchKey: ${key}`);
      return Buffer.from(data);
    },
    async delete(keys) {
      for (const key of keys) objects.delete(key);
    },
    async presignGet(key) {
      return `memory://${key}`;
    },
    async ensureBucket() {},
    keys() {
      return [...objects.keys()];
    },
  };
}
