import { randomUUID } from "node:crypto";
import type { Q } from "@hollow/db";
import { randomHex, sha256 } from "@hollow/shared";

export async function createSession(q: Q, accountId: string, ttlHours: number) {
  const token = randomHex(32);
  await q.query("insert into sessions (id, account_id, token_hash, expires_at) values ($1, $2, $3, now() + ($4 || ' hours')::interval)", [
    randomUUID(), accountId, sha256(token), String(ttlHours),
  ]);
  return token;
}

export async function sessionAccountId(q: Q, token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const r = await q.one<{ account_id: string }>("select account_id from sessions where token_hash = $1 and expires_at > now() and revoked_at is null", [sha256(token)]);
  return r?.account_id ?? null;
}

export const revokeSession = (q: Q, token: string) => q.query("update sessions set revoked_at = now() where token_hash = $1", [sha256(token)]);
export const revokeAllSessions = (q: Q, accountId: string) => q.query("update sessions set revoked_at = now() where account_id = $1 and revoked_at is null", [accountId]);
export const purgeSessions = async (q: Q) =>
  (await q.query("delete from sessions where expires_at < now() - interval '1 day' or revoked_at < now() - interval '1 day' returning id")).length;
