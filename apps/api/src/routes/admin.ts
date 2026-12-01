// Operator API. Admins sign in like everyone else (SIWE); their wallet must be in the admins table. Every
// write is recorded in audit_log with before/after.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit, requireAdmin } from "@hollow/auth";
import { checkInvariants, creditDeposit, creditPromo, getAccount } from "@hollow/ledger";
import { setPrice } from "@hollow/pricing";
import { usdToMicro } from "@hollow/shared";
import type { Ctx } from "../context";
import { route, USD, type Principal } from "../http";
import { ApiError, money } from "../util";

export function adminRoutes(app: FastifyInstance, ctx: Ctx) {
  const admin = async (p: Principal | null, perm: string) => {
    if (p?.kind !== "session") throw new ApiError("forbidden", "Admin actions need a signed-in session, not an API key");
    await requireAdmin(ctx.db, p.address, perm);
    return p.address!;
  };
  const platform = async (code: string) => BigInt((await ctx.db.one<{ b: bigint }>("select balance_micro b from ledger_accounts where owner = 'platform' and code = $1", [code]))?.b ?? 0n);

  route(app, ctx, { method: "GET", url: "/api/admin/overview", summary: "Ledger health, platform totals, review queues, dead jobs", tags: ["admin"], auth: "session" }, async ({ p }) => {
    await admin(p, "read");
    const count = async (sql: string) => Number((await ctx.db.one<{ n: bigint }>(sql))!.n);
    return {
      ledger: await checkInvariants(ctx.db),
      platform: { revenue: money(await platform("revenue")), overage_absorbed: money(-(await platform("overage"))), reorg_loss: money(-(await platform("reorg_loss"))), promo_given: money(-(await platform("promo"))), rewards_paid: money(-(await platform("rewards_pool"))) },
      review: { deposits: await count("select count(*) n from deposits where status = 'review'"), inflows: await count("select count(*) n from unknown_inflows where not resolved") },
      dead_jobs: await count("select count(*) n from queue_jobs where status = 'dead'"),
      open_holds: await count("select count(*) n from calls where status = 'held'"),
    };
  });

  route(app, ctx, { method: "PATCH", url: "/api/admin/models/:id", summary: "Enable/disable a model, change its routes or trial flag", tags: ["admin"], auth: "session", body: z.object({ enabled: z.boolean().optional(), free: z.boolean().optional(), routes: z.array(z.string().regex(/^[a-z0-9]+:.+/)).min(1).optional() }) }, async ({ p, params, body }) => {
    const who = await admin(p, "models");
    const before = await ctx.db.one("select enabled, free, routes from models where id = $1", [params.id]);
    if (!before) throw new ApiError("not_found", "No such model");
    await ctx.db.query("update models set enabled = coalesce($2, enabled), free = coalesce($3, free), routes = coalesce($4::jsonb, routes) where id = $1",
      [params.id, body.enabled ?? null, body.free ?? null, body.routes ? JSON.stringify(body.routes) : null]);
    ctx.catalog.invalidate();
    await audit(ctx.db, who, "model.update", params.id, before, body);
    return { ok: true };
  });

  route(app, ctx, {
    method: "POST", url: "/api/admin/models/:id/prices", summary: "Publish a new price version (old calls keep the version they were billed at)", tags: ["admin"], auth: "session",
    body: z.object({ input_per_1m_usd: USD.optional(), output_per_1m_usd: USD.optional(), unit_usd: USD.optional(), list_input_per_1m_usd: USD.nullable().optional(), list_output_per_1m_usd: USD.nullable().optional(), list_unit_usd: USD.nullable().optional(), list_source: z.string().max(200).nullable().optional() }),
  }, async ({ p, params, body }) => {
    const who = await admin(p, "models");
    const m = (await ctx.catalog.all()).find((x) => x.id === params.id);
    if (!m) throw new ApiError("not_found", "No such model");
    const u = (v: string | null | undefined, keep: bigint | null) => (v === undefined ? keep : v === null ? null : usdToMicro(v));
    const v = await setPrice(ctx.db, params.id, {
      inPer1m: u(body.input_per_1m_usd, m.price.inPer1m)!, outPer1m: u(body.output_per_1m_usd, m.price.outPer1m)!, unit: u(body.unit_usd, m.price.unit)!,
      listInPer1m: u(body.list_input_per_1m_usd, m.price.listInPer1m), listOutPer1m: u(body.list_output_per_1m_usd, m.price.listOutPer1m), listUnit: u(body.list_unit_usd, m.price.listUnit),
      listSource: body.list_source === undefined ? m.price.listSource : body.list_source,
    });
    ctx.catalog.invalidate();
    await audit(ctx.db, who, "model.price", params.id, m.price, body);
    return { model: params.id, version: v };
  });

  route(app, ctx, { method: "GET", url: "/api/admin/deposits", summary: "Deposits by status (default: waiting for review)", tags: ["admin"], auth: "session", query: z.object({ status: z.enum(["review", "credited", "orphaned", "rejected"]).default("review") }) }, async ({ p, query }) => {
    await admin(p, "deposits");
    return { data: await ctx.db.query("select * from deposits where status = $1 order by created_at desc limit 200", [query.status]) };
  });

  route(app, ctx, { method: "POST", url: "/api/admin/deposits/:id/approve", summary: "Credit a deposit under review, at the USD value you set", tags: ["admin"], auth: "session", body: z.object({ usd: USD }) }, async ({ p, params, body }) => {
    const who = await admin(p, "deposits");
    const usd = usdToMicro(body.usd);
    await ctx.db.tx(async (q) => {
      const d = await q.one<{ account_id: string; status: string }>("select account_id, status from deposits where id = $1 for update", [params.id]);
      if (!d || d.status !== "review") throw new ApiError("conflict", "This deposit is not waiting for review");
      await q.query("update deposits set status = 'credited', usd_micro = $2 where id = $1", [params.id, usd]);
      await creditDeposit(q, d.account_id, usd, `dep-review:${params.id}`, { by: who });
      await audit(q, who, "deposit.approve", params.id, { status: "review" }, { usd: body.usd });
    });
    return { ok: true };
  });

  route(app, ctx, { method: "POST", url: "/api/admin/deposits/:id/reject", summary: "Reject a deposit under review (return the tokens off-platform)", tags: ["admin"], auth: "session" }, async ({ p, params }) => {
    const who = await admin(p, "deposits");
    const r = await ctx.db.query("update deposits set status = 'rejected' where id = $1 and status = 'review' returning id", [params.id]);
    if (!r.length) throw new ApiError("conflict", "This deposit is not waiting for review");
    await audit(ctx.db, who, "deposit.reject", params.id);
    return { ok: true };
  });

  route(app, ctx, { method: "GET", url: "/api/admin/inflows", summary: "Transfers we could not match to an account", tags: ["admin"], auth: "session" }, async ({ p }) => {
    await admin(p, "inflows");
    return { data: await ctx.db.query("select * from unknown_inflows where not resolved order by block_number desc limit 200") };
  });

  route(app, ctx, { method: "POST", url: "/api/admin/inflows/:id/assign", summary: "Credit an unmatched transfer to an account", tags: ["admin"], auth: "session", body: z.object({ account_id: z.string().uuid(), usd: USD }) }, async ({ p, params, body }) => {
    const who = await admin(p, "inflows");
    if (!(await getAccount(ctx.db, body.account_id))) throw new ApiError("not_found", "No such account");
    await ctx.db.tx(async (q) => {
      const r = await q.query("update unknown_inflows set resolved = true, account_id = $2 where id = $1 and not resolved returning id", [params.id, body.account_id]);
      if (!r.length) throw new ApiError("conflict", "Already resolved");
      await creditDeposit(q, body.account_id, usdToMicro(body.usd), `inflow:${params.id}`, { by: who });
      await audit(q, who, "inflow.assign", params.id, undefined, body);
    });
    return { ok: true };
  });

  route(app, ctx, { method: "POST", url: "/api/admin/accounts/:id/freeze", summary: "Freeze or unfreeze an account", tags: ["admin"], auth: "session", body: z.object({ frozen: z.boolean(), reason: z.string().max(300) }) }, async ({ p, params, body }) => {
    const who = await admin(p, "accounts");
    const r = await ctx.db.query("update accounts set frozen = $2 where id = $1 returning id", [params.id, body.frozen]);
    if (!r.length) throw new ApiError("not_found", "No such account");
    await audit(ctx.db, who, body.frozen ? "account.freeze" : "account.unfreeze", params.id, undefined, { reason: body.reason });
    return { ok: true };
  });

  route(app, ctx, { method: "POST", url: "/api/admin/promo", summary: "Grant promotional credit", tags: ["admin"], auth: "session", body: z.object({ account_id: z.string().uuid(), usd: USD, reason: z.string().min(3).max(300), idempotency_key: z.string().max(100) }) }, async ({ p, body }) => {
    const who = await admin(p, "promo");
    const r = await ctx.db.tx((q) => creditPromo(q, body.account_id, usdToMicro(body.usd), `promo:${body.idempotency_key}`, { by: who, reason: body.reason }));
    if (!r.duplicate) await audit(ctx.db, who, "promo.grant", body.account_id, undefined, body);
    return { ok: true, duplicate: r.duplicate };
  });

  route(app, ctx, { method: "PUT", url: "/api/admin/flags/:key", summary: "Set a feature flag", tags: ["admin"], auth: "session", body: z.object({ value: z.any() }) }, async ({ p, params, body }) => {
    const who = await admin(p, "flags");
    const before = await ctx.db.one("select value from feature_flags where key = $1", [params.key]);
    await ctx.db.query("insert into feature_flags (key, value, updated_at) values ($1, $2, now()) on conflict (key) do update set value = excluded.value, updated_at = now()", [params.key, JSON.stringify(body.value ?? null)]);
    await audit(ctx.db, who, "flag.set", params.key, before, body.value);
    return { ok: true };
  });

  route(app, ctx, { method: "GET", url: "/api/admin/queue/dead", summary: "Dead-lettered jobs", tags: ["admin"], auth: "session" }, async ({ p }) => {
    await admin(p, "read");
    return { data: await ctx.db.query("select id, queue, attempts, last_error, created_at from queue_jobs where status = 'dead' order by id desc limit 200") };
  });

  route(app, ctx, { method: "POST", url: "/api/admin/queue/:id/retry", summary: "Retry a dead job", tags: ["admin"], auth: "session" }, async ({ p, params }) => {
    const who = await admin(p, "providers");
    const r = await ctx.db.query("update queue_jobs set status = 'pending', attempts = 0, run_at = now() where id = $1 and status = 'dead' returning queue", [params.id]);
    if (!r.length) throw new ApiError("not_found", "No such dead job");
    await audit(ctx.db, who, "queue.retry", params.id);
    return { ok: true };
  });

  route(app, ctx, { method: "GET", url: "/api/admin/audit", summary: "Audit log, newest first", tags: ["admin"], auth: "session", query: z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) }) }, async ({ p, query }) => {
    await admin(p, "read");
    return { data: await ctx.db.query("select * from audit_log order by id desc limit $1", [query.limit]) };
  });
}
