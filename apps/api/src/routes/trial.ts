import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { Ctx } from "../context";
import { route, TRIAL_COOKIE } from "../http";
import { newChallenge, rateLimit, redeemChallenge, utcDay } from "../abuse";
import { ApiError, ipIdentityKey, money } from "../util";
import { sha256 } from "@hollow/shared";

export function trialRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, { method: "GET", url: "/api/trial/challenge", summary: "Get a small proof-of-work puzzle; solving it starts a free trial", tags: ["trial"], auth: "none" }, async ({ req }) => {
    if (!ctx.cfg.TRIAL_ENABLED) throw new ApiError("forbidden", "The free trial is off");
    await rateLimit(ctx.db, `pow:${ipIdentityKey(ctx, req.ip)}`, ctx.cfg.RATE_LIMIT_ANON_RPM);
    return newChallenge(ctx.db, ctx.cfg.TRIAL_POW_BITS);
  });

  route(app, ctx, {
    method: "POST", url: "/api/trial/start", summary: "Redeem a solved puzzle for a trial cookie", tags: ["trial"], auth: "none",
    body: z.object({ id: z.string().uuid(), nonce: z.string().max(32) }),
  }, async ({ req, reply, body }) => {
    if (!ctx.cfg.TRIAL_ENABLED) throw new ApiError("forbidden", "The free trial is off");
    await rateLimit(ctx.db, `pow:${ipIdentityKey(ctx, req.ip)}`, ctx.cfg.RATE_LIMIT_ANON_RPM);
    const token = await redeemChallenge(ctx.db, body.id, body.nonce);
    reply.setCookie(TRIAL_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", secure: ctx.cfg.NODE_ENV === "production", maxAge: 30 * 86400 });
    return { ok: true, chat_per_day: ctx.cfg.TRIAL_CHAT_PER_IDENTITY, media_per_day: ctx.cfg.TRIAL_MEDIA_PER_IDENTITY };
  });

  route(app, ctx, { method: "GET", url: "/api/trial/status", summary: "Free prompts left today, and how much of today's shared free budget is used", tags: ["trial"], auth: "none" }, async ({ req }) => {
    const day = utcDay();
    const tok = req.cookies[TRIAL_COOKIE];
    const u = tok ? await ctx.db.one<{ chat: number; media: number }>("select chat, media from trial_usage where identity = $1 and day = $2", ["c:" + sha256(tok), day]) : null;
    const b = await ctx.db.one<{ spent_micro: bigint }>("select spent_micro from trial_budget where day = $1", [day]);
    const budget = BigInt(Math.round(ctx.cfg.TRIAL_DAILY_BUDGET_USD * 1e6));
    return {
      enabled: ctx.cfg.TRIAL_ENABLED, started: !!tok,
      chat_per_day: ctx.cfg.TRIAL_CHAT_PER_IDENTITY, media_per_day: ctx.cfg.TRIAL_MEDIA_PER_IDENTITY,
      chat_left: tok ? Math.max(0, ctx.cfg.TRIAL_CHAT_PER_IDENTITY - (u?.chat ?? 0)) : 0,
      media_left: tok ? Math.max(0, ctx.cfg.TRIAL_MEDIA_PER_IDENTITY - (u?.media ?? 0)) : 0,
      shared_budget: { total: money(budget), used: money(BigInt(b?.spent_micro ?? 0n)) },
      resets_at: `${day}T24:00:00Z`,
    };
  });
}
