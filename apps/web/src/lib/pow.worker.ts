/// <reference lib="webworker" />
import { solveBatch } from "./pow";

self.onmessage = async (e: MessageEvent<{ salt: string; bits: number }>) => {
  const { salt, bits } = e.data;
  const batch = 4096;
  const t0 = performance.now();
  for (let start = 0; ; start += batch) {
    const found = await solveBatch(salt, bits, start, batch);
    const tried = start + batch;
    if (found) { postMessage({ type: "done", nonce: found, tried, ms: performance.now() - t0 }); return; }
    postMessage({ type: "progress", tried, rate: tried / ((performance.now() - t0) / 1000) });
  }
};
