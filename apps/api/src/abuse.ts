// Rate limits and the free trial, all in Postgres so every API instance shares them.
import { createHash, randomUUID } from "node:crypto";
import type { Db, Q } from "@hollow/db";
import { ApiError, dailySalt, hmac, randomHex, sha256 } from "@hollow/shared";

/** Token bucket: capacity = rpm, refills rpm/60 per second. Throws rate_limited when empty. */
export async function rateLimit(q: Q, key: string, rpm: number) {
  const r = await q.one<{ tokens: number }>(
    `insert into rate_buckets (key, tokens, updated_at) values ($1, $2::float8 - 1, now())
     on conflict (key) do update set
       tokens = greatest(-1, least($2::float8, rate_buckets.tokens + extract(epoch from now() - rate_buckets.updated_at) * $2::float8 / 60) - 1),
       updated_at = now()
     returning tokens`,
    [key, rpm],
  );
  if (r!.tokens < 0) throw new ApiError("rate_limited", "Too many requests. Slow down and retry shortly.", { retry_after_seconds: Math.ceil(60 / rpm) });
}

export const utcDay = () => new Date().toISOString().slice(0, 10);
/** IPs are only ever stored as a hash with a salt that rotates daily. */
export const ipIdentity = (secret: string, ip: string) => "ip:" + hmac(dailySalt(secret), ip);

// ---------- proof-of-work gate for trial cookies (makes mass cookie farming expensive) ----------
export async function newChallenge(q: Q, bits: number) {
  const id = randomUUID(), salt = randomHex(16);
  await q.query("delete from pow_challenges where expires_at < now()");
  await q.query("insert into pow_challenges (id, salt, bits, expires_at) values ($1, $2, $3, now() + interval '10 minutes')", [id, salt, bits]);
  return { id, salt, bits, algorithm: "sha256(salt + nonce) must start with `bits` zero bits" };
}
export const leadingZeroBits = (hex: string) => {
  let n = 0;
  for (const c of hex) {
    const v = parseInt(c, 16);
    if (v === 0) { n += 4; continue; }
    return n + Math.clz32(v) - 28;
  }
  return n;
};
export function solvePow(salt: string, bits: number) {
  for (let i = 0; ; i++) if (leadingZeroBits(createHash("sha256").update(salt + i).digest("hex")) >= bits) return String(i);
}
export async function redeemChallenge(q: Q, id: string, nonce: string) {
  const c = await q.one<{ salt: string; bits: number }>("delete from pow_challenges where id = $1 and expires_at > now() returning salt, bits", [id]);
  if (!c || leadingZeroBits(sha256(c.salt + nonce)) < c.bits) throw new ApiError("forbidden", "Proof of work is missing, expired or wrong");
  return randomHex(24); // the trial token, sent back as an httpOnly cookie
}

export type TrialLimits = { perIdentityChat: number; perIdentityMedia: number; budgetMicro: bigint; ipMultiplier: number };

/**
 * Spend one free call for both the cookie identity and the (hashed) IP, and reserve `holdMicro` from the GLOBAL
 * daily trial budget. All or nothing, in one transaction.
 */
export async function useTrial(db: Db, ids: { cookie: string; ip: string }, media: boolean, holdMicro: bigint, l: TrialLimits) {
  const day = utcDay();
  return db.tx(async (q) => {
    const col = media ? "media" : "chat";
    const lim = media ? l.perIdentityMedia : l.perIdentityChat;
    for (const [id, max] of [[ids.cookie, lim], [ids.ip, lim * l.ipMultiplier]] as const) {
      await q.query("insert into trial_usage (identity, day) values ($1, $2) on conflict do nothing", [id, day]);
      const r = await q.query(`update trial_usage set ${col} = ${col} + 1 where identity = $1 and day = $2 and ${col} < $3 returning ${col}`, [id, day, max]);
      if (!r.length) throw new ApiError("trial_exhausted", media ? "Free media prompts are used up. Connect a wallet to keep going." : "Free prompts are used up. Connect a wallet to keep going.");
    }
    await q.query("insert into trial_budget (day) values ($1) on conflict do nothing", [day]);
    const b = await q.query("update trial_budget set spent_micro = spent_micro + $2 where day = $1 and spent_micro + $2 <= $3 returning day", [day, holdMicro, l.budgetMicro]);
    if (!b.length) throw new ApiError("trial_exhausted", "Today's free usage is used up for everyone. It resets at 00:00 UTC, or connect a wallet.");
  });
}
/** Give back the part of the trial reservation that was not used. */
export const refundTrialBudget = (q: Q, day: string, micro: bigint) =>
  micro > 0n ? q.query("update trial_budget set spent_micro = greatest(0, spent_micro - $2) where day = $1", [day, micro]) : Promise.resolve([]);
