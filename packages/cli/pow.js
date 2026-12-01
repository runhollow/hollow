// The free trial's proof-of-work, the same puzzle the website solves: find a nonce so that
// sha256(salt + nonce) starts with `bits` zero bits.
import { createHash } from "node:crypto";

export function leadingZeroBits(buf) {
  let n = 0;
  for (const b of buf) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; }
  return n;
}

export function solve(salt, bits) {
  for (let i = 0; ; i++) {
    const nonce = i.toString(36);
    if (leadingZeroBits(createHash("sha256").update(salt + nonce).digest()) >= bits) return nonce;
  }
}
