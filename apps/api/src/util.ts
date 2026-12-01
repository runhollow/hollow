import { ApiError, microToUsd } from "@hollow/shared";
import type { Ctx } from "./context";
import { ipIdentity } from "./abuse";

export { ApiError };
export const ipIdentityKey = (ctx: Ctx, ip: string) => ipIdentity(ctx.cfg.SESSION_SECRET, ip);
/** Money goes out as both exact micro-USD (string) and a display USD string. */
export const money = (micro: bigint) => ({ micro: micro.toString(), usd: microToUsd(micro) });
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
