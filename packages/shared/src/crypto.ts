import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
export const hmac = (key: string, s: string) => createHmac("sha256", key).update(s).digest("hex");
export const randomHex = (bytes: number) => randomBytes(bytes).toString("hex");
export const randomId = (prefix: string, bytes = 12) => `${prefix}_${randomHex(bytes)}`;

export function safeEqualHex(a: string, b: string) {
  const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Salt that rotates every UTC day, derived from a server secret. Used to hash IPs for abuse buckets:
 * the raw IP is never stored, and yesterday's hashes cannot be linked to today's.
 */
export const dailySalt = (secret: string, day = new Date().toISOString().slice(0, 10)) => hmac(secret, `ip-salt:${day}`);
