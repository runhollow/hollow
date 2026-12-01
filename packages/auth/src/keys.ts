// API keys: shown once, stored as HMAC-SHA256 with a server pepper (a leaked DB alone can't be brute-forced offline).
import { randomUUID } from "node:crypto";
import type { Q } from "@hollow/db";
import { ApiError, hmac, randomHex } from "@hollow/shared";

export const SCOPES = ["inference", "jobs", "usage:read"] as const;
export type Scope = (typeof SCOPES)[number];

export type ApiKeyRow = {
  id: string; account_id: string; created_by: string; name: string; prefix: string; scopes: Scope[]; model_allowlist: string[];
  cap_micro: bigint | null; spent_micro: bigint; reserved_micro: bigint; rate_limit_rpm: number | null;
  expires_at: Date | null; revoked_at: Date | null; last_used_at: Date | null; created_at: Date;
};

export function newKey(prefix: string, pepper: string) {
  const raw = prefix + randomHex(24);
  return { raw, hash: hmac(pepper, raw), display: raw.slice(0, prefix.length + 4) + "…" + raw.slice(-4) };
}

export async function createKey(
  q: Q,
  p: { accountId: string; createdBy: string; name: string; scopes?: Scope[]; models?: string[]; capMicro?: bigint | null; expiresDays?: number | null; rpm?: number | null; prefix: string; pepper: string },
) {
  const live = await q.one<{ n: bigint }>("select count(*) n from api_keys where account_id = $1 and revoked_at is null", [p.accountId]);
  if (Number(live!.n) >= 50) throw new ApiError("invalid_request", "Up to 50 live keys per account");
  const k = newKey(p.prefix, p.pepper);
  const id = randomUUID();
  await q.query(
    `insert into api_keys (id, account_id, created_by, name, prefix, key_hash, scopes, model_allowlist, cap_micro, rate_limit_rpm, expires_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, case when $11::int is null then null else now() + ($11::int || ' days')::interval end)`,
    [id, p.accountId, p.createdBy, p.name.slice(0, 60) || "Untitled key", k.display, k.hash, JSON.stringify(p.scopes ?? ["inference", "jobs"]),
      JSON.stringify(p.models ?? []), p.capMicro ?? null, p.rpm ?? null, p.expiresDays ?? null],
  );
  return { id, key: k.raw, prefix: k.display };
}

export async function keyFromRaw(q: Q, raw: string, pepper: string): Promise<ApiKeyRow | "invalid"> {
  const k = await q.one<ApiKeyRow>("select * from api_keys where key_hash = $1", [hmac(pepper, raw)]);
  if (!k || k.revoked_at || (k.expires_at && new Date(k.expires_at).getTime() < Date.now())) return "invalid";
  return k;
}

export function keyAllows(k: ApiKeyRow | undefined, modelId: string, scope: Scope) {
  if (!k) return;
  if (!k.scopes.includes(scope)) throw new ApiError("forbidden", `This key lacks the "${scope}" scope`);
  if (k.model_allowlist.length && !k.model_allowlist.includes(modelId)) throw new ApiError("model_not_allowed", `This key is not allowed to call ${modelId}`);
}
