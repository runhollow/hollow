import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { randomHex } from "@hollow/shared";
import type { Ctx } from "../context";
import { route } from "../http";
import { assertPublicUrl } from "../ssrf";
import { jobWebhookSecret, WEBHOOK_EVENTS } from "../webhook";
import { ApiError } from "../util";

export function webhookRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, { method: "GET", url: "/api/webhooks", summary: "Webhook endpoints, and the secret that signs per-job webhook_url callbacks", tags: ["webhooks"], auth: "session", perm: "webhooks:write" }, async ({ p }) => ({
    job_webhook_secret: jobWebhookSecret(ctx.cfg.SESSION_SECRET, p!.accountId),
    events: WEBHOOK_EVENTS,
    data: await ctx.db.query("select id, url, events, active, created_at from webhooks where account_id = $1 order by created_at", [p!.accountId]),
  }));

  route(app, ctx, {
    method: "POST", url: "/api/webhooks", summary: "Add an endpoint (https, public address). Its signing secret is shown once.", tags: ["webhooks"], auth: "session", perm: "webhooks:write",
    body: z.object({ url: z.string().url().max(2000), events: z.array(z.enum(WEBHOOK_EVENTS as [string, ...string[]])).min(1) }),
  }, async ({ p, body }) => {
    await assertPublicUrl(body.url, ctx.cfg.NODE_ENV !== "production");
    const n = await ctx.db.one<{ n: bigint }>("select count(*) n from webhooks where account_id = $1", [p!.accountId]);
    if (Number(n!.n) >= 10) throw new ApiError("invalid_request", "Up to 10 webhook endpoints per account");
    const id = randomUUID(), secret = "whsec_" + randomHex(24);
    await ctx.db.query("insert into webhooks (id, account_id, url, secret, events) values ($1,$2,$3,$4,$5)", [id, p!.accountId, body.url, secret, JSON.stringify(body.events)]);
    return { id, url: body.url, events: body.events, secret };
  });

  route(app, ctx, { method: "DELETE", url: "/api/webhooks/:id", summary: "Remove an endpoint", tags: ["webhooks"], auth: "session", perm: "webhooks:write" }, async ({ p, params }) => {
    const r = await ctx.db.query("delete from webhooks where id = $1 and account_id = $2 returning id", [params.id, p!.accountId]);
    if (!r.length) throw new ApiError("not_found", "No such webhook");
    return { ok: true };
  });
}
