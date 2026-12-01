// Who pays for an inference call: an API key, a session (the app), an x402 payment, or the free trial.
import type { FastifyReply, FastifyRequest } from "fastify";
import type { ApiKeyRow } from "@hollow/auth";
import type { CallSource } from "@hollow/ledger";
import { ApiError, sha256 } from "@hollow/shared";
import type { Ctx } from "./context";
import { actAs, principalOf, TRIAL_COOKIE } from "./http";
import { rateLimit, refundTrialBudget, useTrial, utcDay } from "./abuse";
import { ipIdentityKey } from "./util";
import { paymentRequired, payWithX402 } from "./x402";

export type Caller = {
  accountId: string | null;
  keyId: string | null;
  key?: ApiKeyRow;
  source: CallSource;
  trial?: { cookie: string; ip: string; day: string };
};

/** Identify and rate-limit the caller. Trial callers are only admitted later, once the hold is known (reserveTrial). */
export async function resolveCaller(ctx: Ctx, req: FastifyRequest, reply: FastifyReply, opts: { minMicro: bigint; trialOk: boolean }): Promise<Caller> {
  const p = await principalOf(ctx, req, false, "any");
  let c: Caller | null = null;
  if (p?.kind === "key") c = { accountId: p.accountId, keyId: p.key.id, key: p.key, source: "api" };
  else if (p?.kind === "session") {
    await actAs(ctx, req, p, "inference");
    c = { accountId: p.accountId, keyId: null, source: "app" };
  } else if (req.headers["x-payment"]) {
    c = { accountId: await payWithX402(ctx, req, reply, String(req.headers["x-payment"]), opts.minMicro), keyId: null, source: "x402" };
  } else if (ctx.cfg.TRIAL_ENABLED && opts.trialOk && req.cookies?.[TRIAL_COOKIE]) {
    c = { accountId: null, keyId: null, source: "trial", trial: { cookie: "c:" + sha256(req.cookies[TRIAL_COOKIE]!), ip: ipIdentityKey(ctx, req.ip), day: utcDay() } };
  }
  if (!c) {
    if (ctx.cfg.X402_ENABLED) throw paymentRequired(ctx, req, opts.minMicro);
    throw new ApiError("unauthenticated", "Send an API key (Authorization: Bearer ...), sign in, or start a free trial");
  }
  if (c.key) await rateLimit(ctx.db, `key:${c.key.id}`, c.key.rate_limit_rpm ?? ctx.cfg.RATE_LIMIT_RPM_DEFAULT);
  else if (c.accountId) await rateLimit(ctx.db, `acct:${c.accountId}`, ctx.cfg.RATE_LIMIT_RPM_DEFAULT);
  else await rateLimit(ctx.db, `anon:${c.trial!.ip}`, ctx.cfg.RATE_LIMIT_ANON_RPM);
  return c;
}

export async function reserveTrial(ctx: Ctx, c: Caller, media: boolean, holdMicro: bigint) {
  if (!c.trial) return;
  await useTrial(ctx.db, c.trial, media, holdMicro, {
    perIdentityChat: ctx.cfg.TRIAL_CHAT_PER_IDENTITY, perIdentityMedia: ctx.cfg.TRIAL_MEDIA_PER_IDENTITY,
    budgetMicro: BigInt(Math.round(ctx.cfg.TRIAL_DAILY_BUDGET_USD * 1e6)), ipMultiplier: 3,
  });
}
export const releaseTrial = (ctx: Ctx, c: Caller, unused: bigint) => (c.trial ? refundTrialBudget(ctx.db, c.trial.day, unused) : Promise.resolve([]));
