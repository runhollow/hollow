import type { FastifyInstance } from "fastify";
import { parseRoute } from "@hollow/providers";
import type { Ctx } from "../context";
import { listed } from "../listed";
import { route } from "../http";

export function statusRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, { method: "GET", url: "/healthz", summary: "Liveness", tags: ["status"], auth: "none", hidden: true }, async () => ({ ok: true }));

  route(app, ctx, { method: "GET", url: "/readyz", summary: "Readiness (database reachable)", tags: ["status"], auth: "none", hidden: true }, async ({ reply }) => {
    try {
      await ctx.db.query("select 1");
      return { ok: true };
    } catch {
      return reply.code(503).send({ ok: false });
    }
  });

  route(app, ctx, { method: "GET", url: "/status", summary: "Public status: each model's hosts and circuit state, chain sync, last anchored epoch", tags: ["status"], auth: "none" }, async () => {
    const models = await ctx.catalog.all();
    const cursors = await ctx.db.query<{ chain_id: number; stream: string; block_number: bigint; updated: string }>("select chain_id, stream, block_number from indexer_cursors order by 1, 2");
    const epoch = await ctx.db.one<{ id: bigint; status: string; receipts_root: string | null; anchor_tx: string | null }>("select id, status, receipts_root, anchor_tx from epochs where status <> 'open' order by id desc limit 1");
    const queue = await ctx.db.query<{ queue: string; status: string; n: bigint }>("select queue, status, count(*) n from queue_jobs where status in ('pending','running','dead') group by 1, 2");
    return {
      build: ctx.cfg.BUILD_SHA || "dev",
      models: models.filter((m) => listed(ctx, m)).map((m) => ({
        id: m.id,
        available: !!ctx.router.available(m.routes),
        hosts: m.routes.map((r) => {
          const x = parseRoute(r);
          const configured = !!(ctx.router.chatAdapters[x.adapter]?.configured() || ctx.router.mediaAdapters[x.adapter]?.configured() || ctx.router.sealedAdapters[x.adapter]);
          return { adapter: x.adapter, configured, circuit_open: ctx.router.breaker.isOpen(`${x.adapter}:${x.model}`) };
        }),
      })),
      chains: cursors.map((c) => ({ chain_id: c.chain_id, stream: c.stream, block: c.block_number.toString() })),
      last_epoch: epoch ? { id: epoch.id.toString(), status: epoch.status, receipts_root: epoch.receipts_root, anchor_tx: epoch.anchor_tx } : null,
      queues: queue.map((q) => ({ queue: q.queue, status: q.status, count: Number(q.n) })),
      // pay-per-request (x402): on only when it is switched on and has an asset and a payee to pay
      x402: { enabled: !!(ctx.cfg.X402_ENABLED && ctx.cfg.X402_ASSET && ctx.cfg.X402_PAY_TO), chain_id: ctx.cfg.X402_CHAIN_ID },
    };
  });
}
