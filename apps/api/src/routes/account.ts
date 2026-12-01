import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { createKey, SCOPES } from "@hollow/auth";
import { balances, getAccount, history } from "@hollow/ledger";
import { accountRef, depositAddressFromXpub } from "@hollow/chain";
import { usdToMicro } from "@hollow/shared";
import type { Ctx } from "../context";
import { route, USD } from "../http";
import { ApiError, money } from "../util";

const KeyCreate = z.object({
  name: z.string().max(60).default("Untitled key"),
  scopes: z.array(z.enum(SCOPES)).min(1).optional(),
  models: z.array(z.string()).max(100).optional(),
  cap_usd: USD.nullable().optional(),
  expires_days: z.number().int().min(1).max(3650).nullable().optional(),
  rate_limit_rpm: z.number().int().min(1).max(100_000).nullable().optional(),
});
const KeyPatch = z.object({
  name: z.string().max(60).optional(),
  models: z.array(z.string()).max(100).optional(),
  cap_usd: USD.nullable().optional(),
  rate_limit_rpm: z.number().int().min(1).max(100_000).nullable().optional(),
});

const keyView = (k: Record<string, unknown>) => ({
  id: k.id, name: k.name, prefix: k.prefix, scopes: k.scopes, models: k.model_allowlist,
  cap: k.cap_micro == null ? null : money(BigInt(k.cap_micro as bigint)), spent: money(BigInt(k.spent_micro as bigint)), reserved: money(BigInt(k.reserved_micro as bigint)),
  rate_limit_rpm: k.rate_limit_rpm, expires_at: k.expires_at, revoked_at: k.revoked_at, last_used_at: k.last_used_at, created_at: k.created_at,
});

export function accountRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, { method: "GET", url: "/api/me", summary: "The signed-in account, its wallets, orgs and deposit details", tags: ["account"], auth: "session", perm: "billing:read" }, async ({ p }) => {
    const a = (await getAccount(ctx.db, p!.accountId))!;
    const wallets = await ctx.db.query("select address, kind, verified_at from account_wallets where account_id = $1 order by verified_at", [p!.actorId]);
    const orgs = await ctx.db.query("select o.id, o.name, m.role from org_members m join accounts o on o.id = m.org_id where m.member_id = $1", [p!.actorId]);
    const admin = p!.kind === "session" && p!.address ? await ctx.db.one<{ role: string }>("select role from admins where address = $1", [p!.address.toLowerCase()]) : null;
    return {
      id: a.id, kind: a.kind, name: a.name, frozen: a.frozen, created_at: a.created_at, acting_as: p!.accountId !== p!.actorId ? p!.accountId : null,
      wallets, orgs, admin_role: admin?.role ?? null,
      deposit: {
        // Vault path: deposit(token, amount, accountRef) on the DepositVault of any configured chain.
        account_ref: accountRef(a.id),
        vaults: ctx.cfg.chains.filter((c) => c.contracts.vault).map((c) => ({ chain_id: c.id, name: c.name, vault: c.contracts.vault, tokens: c.stables })),
        // HD path: a plain transfer to your own address (derived from an xpub; the API can't move these funds).
        address: ctx.cfg.DEPOSIT_XPUB && a.hd_index != null ? depositAddressFromXpub(ctx.cfg.DEPOSIT_XPUB, a.hd_index) : null,
      },
    };
  });

  route(app, ctx, {
    method: "PATCH", url: "/api/me", summary: "Rename your personal account (shown only to you and orgs you join)", tags: ["account"], auth: "session",
    body: z.object({ name: z.string().trim().max(60).nullable() }),
  }, async ({ p, body }) => {
    const name = body.name ? body.name : null;
    await ctx.db.query("update accounts set name = $2 where id = $1", [p!.actorId, name]);
    return { ok: true, name };
  });

  route(app, ctx, { method: "GET", url: "/api/me/balance", summary: "Available, held (open calls) and withdrawing balance", tags: ["account"], auth: "any", perm: "billing:read" }, async ({ p }) => {
    const b = await balances(ctx.db, p!.accountId);
    return { available: money(b.available), held: money(b.held), withdrawing: money(b.withdrawing), discount_bps: await ctx.discountFor(p!.accountId) };
  });

  route(app, ctx, {
    method: "GET", url: "/api/me/ledger", summary: "Ledger entries, newest first", tags: ["account"], auth: "session", perm: "billing:read",
    query: z.object({ before: z.coerce.bigint().optional(), limit: z.coerce.number().int().min(1).max(200).default(50) }),
  }, async ({ p, query }) => {
    const rows = await history(ctx.db, p!.accountId, query.limit, query.before);
    return { data: rows.map((r) => ({ id: r.id.toString(), kind: r.kind, bucket: r.code, amount: money(BigInt(r.amount_micro)), at: r.created_at, meta: r.meta })), next: rows.length === query.limit ? rows.at(-1)!.id.toString() : null };
  });

  route(app, ctx, {
    method: "GET", url: "/api/me/usage", summary: "Spend and tokens per day and model", tags: ["account"], auth: "any", perm: "usage:read",
    query: z.object({ days: z.coerce.number().int().min(1).max(365).default(30) }),
  }, async ({ p, query }) => {
    if (p!.kind === "key" && !p!.key.scopes.includes("usage:read")) throw new ApiError("forbidden", 'This key lacks the "usage:read" scope');
    const rows = await ctx.db.query<{ day: string; model_id: string; calls: bigint; cost: bigint; list_cost: bigint | null; tok_in: bigint; tok_out: bigint; units: bigint }>(
      `select to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day, model_id, count(*) calls, coalesce(sum(cost_micro),0)::bigint cost,
              sum(list_cost_micro)::bigint list_cost, coalesce(sum(tok_in),0)::bigint tok_in, coalesce(sum(tok_out),0)::bigint tok_out, coalesce(sum(units),0)::bigint units
       from calls where account_id = $1 and status = 'settled' and created_at > now() - ($2 || ' days')::interval group by 1, 2 order by 1 desc, 2`,
      [p!.accountId, String(query.days)],
    );
    return { data: rows.map((r) => ({ day: r.day, model: r.model_id, calls: Number(r.calls), cost: money(BigInt(r.cost)), list_cost: r.list_cost == null ? null : money(BigInt(r.list_cost)), tokens_in: r.tok_in.toString(), tokens_out: r.tok_out.toString(), units: r.units.toString() })) };
  });

  route(app, ctx, {
    method: "GET", url: "/api/me/activity", summary: "Recent calls with their receipt leaves (no prompts or replies are ever stored)", tags: ["account"], auth: "session", perm: "usage:read",
    query: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }),
  }, async ({ p, query }) => {
    const rows = await ctx.db.query(
      `select c.id, c.model_id, c.kind, c.source, c.status, c.provider, c.tok_in, c.tok_out, c.units, c.held_micro, c.cost_micro, c.list_cost_micro, c.discount_bps, c.epoch, c.created_at, c.settled_at,
              k.name key_name, r.leaf
       from calls c left join api_keys k on k.id = c.key_id left join receipts r on r.call_id = c.id
       where c.account_id = $1 order by c.created_at desc limit $2`,
      [p!.accountId, query.limit],
    );
    return { data: rows };
  });

  // ---------- API keys ----------
  route(app, ctx, { method: "GET", url: "/api/keys", summary: "List API keys", tags: ["keys"], auth: "session", perm: "keys:read" }, async ({ p }) => {
    const rows = await ctx.db.query<Record<string, unknown>>("select * from api_keys where account_id = $1 order by created_at desc", [p!.accountId]);
    return { data: rows.map(keyView) };
  });

  route(app, ctx, { method: "POST", url: "/api/keys", summary: "Create an API key (the full key is shown once)", tags: ["keys"], auth: "session", perm: "keys:write", body: KeyCreate }, async ({ p, body }) => {
    const k = await createKey(ctx.db, {
      accountId: p!.accountId, createdBy: p!.actorId, name: body.name, scopes: body.scopes, models: body.models,
      capMicro: body.cap_usd == null ? null : usdToMicro(body.cap_usd), expiresDays: body.expires_days ?? null, rpm: body.rate_limit_rpm ?? null,
      prefix: ctx.cfg.API_KEY_PREFIX, pepper: ctx.cfg.KEY_PEPPER,
    });
    return { id: k.id, key: k.key, prefix: k.prefix, note: "Store this key now. It is not shown again." };
  });

  route(app, ctx, { method: "PATCH", url: "/api/keys/:id", summary: "Rename a key or change its cap, model allow-list or rate limit", tags: ["keys"], auth: "session", perm: "keys:write", body: KeyPatch }, async ({ p, params, body }) => {
    const sets: string[] = [], vals: unknown[] = [params.id, p!.accountId];
    const add = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
    if (body.name !== undefined) add("name", body.name || "Untitled key");
    if (body.models !== undefined) add("model_allowlist", JSON.stringify(body.models));
    if (body.cap_usd !== undefined) add("cap_micro", body.cap_usd == null ? null : usdToMicro(body.cap_usd));
    if (body.rate_limit_rpm !== undefined) add("rate_limit_rpm", body.rate_limit_rpm);
    if (!sets.length) throw new ApiError("invalid_request", "Nothing to change");
    const r = await ctx.db.query<Record<string, unknown>>(`update api_keys set ${sets.join(", ")} where id = $1 and account_id = $2 and revoked_at is null returning *`, vals);
    if (!r.length) throw new ApiError("not_found", "No such live key");
    return keyView(r[0]);
  });

  route(app, ctx, { method: "DELETE", url: "/api/keys/:id", summary: "Revoke a key (takes effect immediately)", tags: ["keys"], auth: "session", perm: "keys:write" }, async ({ p, params }) => {
    const r = await ctx.db.query("update api_keys set revoked_at = now() where id = $1 and account_id = $2 and revoked_at is null returning id", [params.id, p!.accountId]);
    if (!r.length) throw new ApiError("not_found", "No such live key");
    return { revoked: params.id };
  });
}
