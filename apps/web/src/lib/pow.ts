// The free trial's proof of work: find a nonce so sha256(salt + nonce) starts with `bits` zero bits.
// Runs in a Web Worker (pow.worker.ts) so the page stays responsive; the core is pure and tested.

export function leadingZeroBits(bytes: Uint8Array): number {
  let n = 0;
  for (const b of bytes) {
    if (b === 0) { n += 8; continue; }
    return n + Math.clz32(b) - 24;
  }
  return n;
}

const enc = new TextEncoder();

export async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

/** Tries nonces from `start`, `batch` at a time; returns the nonce found, or null if none in this batch. */
export async function solveBatch(salt: string, bits: number, start: number, batch: number): Promise<string | null> {
  for (let i = start; i < start + batch; i++) {
    const nonce = i.toString(36);
    if (leadingZeroBits(await sha256(salt + nonce)) >= bits) return nonce;
  }
  return null;
}

export async function solve(salt: string, bits: number, onProgress?: (tried: number) => void, signal?: AbortSignal): Promise<string> {
  const batch = 2048;
  for (let start = 0; ; start += batch) {
    if (signal?.aborted) throw new Error("aborted");
    const found = await solveBatch(salt, bits, start, batch);
    onProgress?.(start + batch);
    if (found) return found;
  }
}
