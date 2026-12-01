// Blob storage for finished media. Local disk here; an S3/R2 implementation only has to provide these four calls.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface BlobStorage {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
}

const safe = (k: string) => {
  if (!/^[A-Za-z0-9_.-]+$/.test(k)) throw new Error("bad storage key");
  return k;
};

export class LocalStorage implements BlobStorage {
  constructor(private dir: string) {}
  async put(key: string, data: Buffer) {
    await mkdir(this.dir, { recursive: true });
    await writeFile(path.join(this.dir, safe(key)), data);
  }
  async get(key: string) {
    return readFile(path.join(this.dir, safe(key))).catch(() => null);
  }
  async delete(key: string) {
    await rm(path.join(this.dir, safe(key)), { force: true });
  }
}

export class MemoryStorage implements BlobStorage {
  m = new Map<string, Buffer>();
  async put(k: string, d: Buffer) { this.m.set(k, d); }
  async get(k: string) { return this.m.get(k) ?? null; }
  async delete(k: string) { this.m.delete(k); }
}
