// Promo codes: an admin mints a code worth a fixed USD amount (shown once, stored only as a hash), anyone signed in
// redeems it once per account until it runs out, expires or is disabled. The credit is an ordinary promo ledger entry.
import { createHash, randomInt } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit, requireAdmin } from "@hollow/auth";
import { creditPromo } from "@hollow/ledger";
import { usdToMicro } from "@hollow/shared";
import { rateLimit } from "../abuse";
import type { Ctx } from "../context";
import { route, USD, type Principal } from "../http";
import { ApiError, money } from "../util";

// No 0/O/1/I/L, so a code read off a screen or a card can't be mistyped into another valid one.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
// The prefix is HOLLOW- on new codes; STATIC- and VEIL- codes handed out before the renames still redeem. A code body is 12 characters.
export const normalise = (code: string) => {
  const s = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.length === 18 && s.startsWith("HOLLOW")) return s.slice(6);
  if (s.length === 18 && s.startsWith("STATIC")) return s.slice(6);
  if (s.length === 16 && s.startsWith("VEIL")) return s.slice(4);
  return s;
};
export const hashCode = (code: string) => createHash("sha256").update(`static-promo:${normalise(code)}`).digest("hex");
/** The hash a code had before the rename (old salt). Looked up when the new hash finds nothing. */
export const legacyHashCode = (code: string) => createHash("sha256").update(`veil-promo:${normalise(code)}`).digest("hex");
export function newCode() {
  let s = "";
  for (let i = 0; i < 12; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `HOLLOW-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`;
}

type CodeRow = { hash: string; hint: string; amount_micro: bigint; max_uses: number; uses: number; expires_at: Date | null; note: string | null; created_by: string; disabled_at: Date | null; created_at: Date };
const view = (c: CodeRow) => ({
  id: c.hash, hint: c.hint, amount: money(BigInt(c.amount_micro)), max_uses: c.max_uses, uses: c.uses, expires_at: c.expires_at, note: c.note,
  created_by: c.created_by, disabled_at: c.disabled_at, created_at: c.created_at,
  state: c.disabled_at ? "disabled" : c.expires_at && new Date(c.expires_at) < new Date() ? "expired" : c.uses >= c.max_uses ? "used up" : "active",
});

export function promoRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, {
    method: "POST", url: "/api/redeem", summary: "Redeem a promo code into the balance (once per account)", tags: ["billing"], auth: "session", perm: "billing:read",
    body: z.object({ code: z.string().min(4).max(64) }),
  }, async ({ p, body }) => {
    // Per person, not per account, so switching between orgs doesn't buy more guesses.
    await rateLimit(ctx.db, `redeem:${p!.actorId}`, 6);
    const r = await ctx.db.tx(async (q) => {
      const found = await q.query<{ hash: string }>("select hash from promo_codes where hash = any($1)", [[hashCode(body.code), legacyHashCode(body.code)]]);
      const h = found[0]?.hash ?? hashCode(body.code);
      const c = await q.one<CodeRow>("select * from promo_codes where hash = $1 for update", [h]);
      if (!c || c.disabled_at) throw new ApiError("not_found", "That code isn't valid. Check it and try again.");
      if (c.expires_at && new Date(c.expires_at) < new Date()) throw new ApiError("gone", "That code has expired.");
      if (c.uses >= c.max_uses) throw new ApiError("gone", "That code has already been used up.");
      const ins = await q.query("insert into promo_redemptions (code_hash, account_id, amount_micro) values ($1, $2, $3) on conflict do nothing returning code_hash", [h, p!.accountId, c.amount_micro]);
      if (!ins.length) throw new ApiError("conflict", "This account has already redeemed that code.");
      await q.query("update promo_codes set uses = uses + 1 where hash = $1", [h]);
      const amount = BigInt(c.amount_micro);
      await creditPromo(q, p!.accountId, amount, `code:${h}:${p!.accountId}`, { reason: "Promo code", code: `…${c.hint}` });
      return amount;
    });
    return { ok: true, added: money(r) };
  });

  const admin = async (p: Principal | null) => {
    if (p?.kind !== "session") throw new ApiError("forbidden", "Admin actions need a signed-in session, not an API key");
    await requireAdmin(ctx.db, p.address, "promo");
    return p.address!;
  };

  route(app, ctx, { method: "GET", url: "/api/admin/codes", summary: "Promo codes (hashes and hints only)", tags: ["admin"], auth: "session" }, async ({ p }) => {
    await admin(p);
    return { data: (await ctx.db.query<CodeRow>("select * from promo_codes order by created_at desc limit 200")).map(view) };
  });

  route(app, ctx, {
    method: "POST", url: "/api/admin/codes", summary: "Mint a promo code (the code is returned once)", tags: ["admin"], auth: "session",
    body: z.object({ usd: USD, max_uses: z.number().int().min(1).max(100_000).default(1), expires_days: z.number().int().min(1).max(3650).nullable().optional(), note: z.string().max(200).optional() }),
  }, async ({ p, body }) => {
    const who = await admin(p);
    const amount = usdToMicro(body.usd);
    if (amount <= 0n) throw new ApiError("invalid_request", "usd: must be more than zero", { param: "usd" });
    const code = newCode();
    const row = await ctx.db.one<CodeRow>(
      `insert into promo_codes (hash, hint, amount_micro, max_uses, expires_at, note, created_by)
       values ($1, $2, $3, $4, case when $5::int is null then null else now() + ($5::int || ' days')::interval end, $6, $7) returning *`,
      [hashCode(code), code.slice(-4), amount, body.max_uses, body.expires_days ?? null, body.note ?? null, who],
    );
    await audit(ctx.db, who, "promo.code.create", row!.hash, undefined, { usd: body.usd, max_uses: body.max_uses, expires_days: body.expires_days ?? null, note: body.note ?? null });
    return { code, ...view(row!) };
  });

  route(app, ctx, { method: "POST", url: "/api/admin/codes/:id/disable", summary: "Disable a promo code", tags: ["admin"], auth: "session" }, async ({ p, params }) => {
    const who = await admin(p);
    const r = await ctx.db.query("update promo_codes set disabled_at = now() where hash = $1 and disabled_at is null returning hash", [params.id]);
    if (!r.length) throw new ApiError("not_found", "No such active code");
    await audit(ctx.db, who, "promo.code.disable", params.id);
    return { ok: true };
  });
}
