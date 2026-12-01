import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { createSession, issueNonce, revokeAllSessions, revokeSession, verifySiwe } from "@hollow/auth";
import { upsertAccountByWallet } from "@hollow/ledger";
import { sha256 } from "@hollow/shared";
import { ApiError, ipIdentityKey } from "../util";
import type { Ctx } from "../context";
import { LEGACY_COOKIES, route, SESSION_COOKIE } from "../http";

const LEGACY_SESSIONS = Object.keys(LEGACY_COOKIES).filter((k) => LEGACY_COOKIES[k] === SESSION_COOKIE);
/** Clears the session cookie under its current and every older name. */
const clearSession = (reply: FastifyReply) => LEGACY_SESSIONS.reduce((r, k) => r.clearCookie(k, { path: "/" }), reply.clearCookie(SESSION_COOKIE, { path: "/" }));
import { rateLimit } from "../abuse";

const Signed = z.object({ message: z.string().min(20).max(4000), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) });

export function setSessionCookie(ctx: Ctx, reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", path: "/", secure: ctx.cfg.NODE_ENV === "production", maxAge: ctx.cfg.SESSION_TTL_HOURS * 3600,
  });
}

export function authRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, { method: "GET", url: "/api/auth/nonce", summary: "Get a one-time nonce for a Sign-In with Ethereum message", tags: ["auth"], auth: "none" }, async ({ req }) => {
    await rateLimit(ctx.db, `nonce:${ipIdentityKey(ctx, req.ip)}`, ctx.cfg.RATE_LIMIT_ANON_RPM);
    return { nonce: await issueNonce(ctx.db), domains: ctx.cfg.SIWE_DOMAINS, chainIds: ctx.cfg.ALLOWED_CHAIN_IDS };
  });

  route(app, ctx, { method: "POST", url: "/api/auth/verify", summary: "Sign in with a signed SIWE message (EOA, EIP-1271 or EIP-6492 wallets)", tags: ["auth"], auth: "none", body: Signed }, async ({ req, reply, body }) => {
    await rateLimit(ctx.db, `verify:${ipIdentityKey(ctx, req.ip)}`, ctx.cfg.RATE_LIMIT_ANON_RPM);
    const v = await verifySiwe(ctx.db, { message: body.message, signature: body.signature as `0x${string}`, domains: ctx.cfg.SIWE_DOMAINS, allowedChainIds: ctx.cfg.ALLOWED_CHAIN_IDS, clientFor: ctx.clientFor });
    const account = await ctx.db.tx((q) => upsertAccountByWallet(q, v.address, v.walletKind));
    const token = await createSession(ctx.db, account.id, ctx.cfg.SESSION_TTL_HOURS);
    setSessionCookie(ctx, reply, token);
    return { account: { id: account.id, address: v.address, wallet_kind: v.walletKind } };
  });

  route(app, ctx, { method: "POST", url: "/api/auth/logout", summary: "End this session", tags: ["auth"], auth: "none" }, async ({ req, reply }) => {
    const t = req.cookies[SESSION_COOKIE];
    if (t) await revokeSession(ctx.db, t);
    clearSession(reply);
    return { ok: true };
  });

  // Sessions hold no IP or user agent (Hollow never records them), so the list can only tell them apart by age.
  route(app, ctx, { method: "GET", url: "/api/auth/sessions", summary: "Your signed-in sessions (no IP or device is stored)", tags: ["auth"], auth: "session" }, async ({ req, p }) => {
    const mine = req.cookies[SESSION_COOKIE] ? sha256(req.cookies[SESSION_COOKIE]!) : "";
    const rows = await ctx.db.query<{ id: string; created_at: Date; expires_at: Date; token_hash: string }>(
      "select id, created_at, expires_at, token_hash from sessions where account_id = $1 and revoked_at is null and expires_at > now() order by created_at desc limit 100", [p!.actorId]);
    return { data: rows.map((r) => ({ id: r.id, created_at: r.created_at, expires_at: r.expires_at, current: r.token_hash === mine })) };
  });

  route(app, ctx, { method: "DELETE", url: "/api/auth/sessions/:id", summary: "End one session", tags: ["auth"], auth: "session" }, async ({ req, reply, p, params }) => {
    if (!/^[0-9a-f-]{36}$/i.test(params.id)) throw new ApiError("not_found", "No such session");
    const r = await ctx.db.query<{ token_hash: string }>("update sessions set revoked_at = now() where id = $1 and account_id = $2 and revoked_at is null returning token_hash", [params.id, p!.actorId]);
    if (!r.length) throw new ApiError("not_found", "No such session");
    const current = !!req.cookies[SESSION_COOKIE] && r[0]!.token_hash === sha256(req.cookies[SESSION_COOKIE]!);
    if (current) clearSession(reply);
    return { ok: true, current };
  });

  route(app, ctx, { method: "POST", url: "/api/auth/logout-all", summary: "End every session of this account", tags: ["auth"], auth: "session" }, async ({ p, reply }) => {
    await revokeAllSessions(ctx.db, p!.actorId);
    clearSession(reply);
    return { ok: true };
  });

  route(app, ctx, { method: "POST", url: "/api/auth/wallets/link", summary: "Link another wallet to this account (sign a SIWE message with it)", tags: ["auth"], auth: "session", body: Signed }, async ({ p, body }) => {
    const v = await verifySiwe(ctx.db, { message: body.message, signature: body.signature as `0x${string}`, domains: ctx.cfg.SIWE_DOMAINS, allowedChainIds: ctx.cfg.ALLOWED_CHAIN_IDS, clientFor: ctx.clientFor });
    const addr = v.address.toLowerCase();
    const owner = await ctx.db.one<{ account_id: string }>("select account_id from account_wallets where address = $1", [addr]);
    if (owner && owner.account_id !== p!.actorId) throw new ApiError("conflict", "That wallet already belongs to another account");
    await ctx.db.query("insert into account_wallets (address, account_id, kind) values ($1, $2, $3) on conflict (address) do nothing", [addr, p!.actorId, v.walletKind]);
    return { linked: v.address };
  });

  route(app, ctx, { method: "DELETE", url: "/api/auth/wallets/:address", summary: "Unlink a wallet (not the last one)", tags: ["auth"], auth: "session" }, async ({ p, params }) => {
    const n = await ctx.db.one<{ n: bigint }>("select count(*) n from account_wallets where account_id = $1", [p!.actorId]);
    if (Number(n!.n) <= 1) throw new ApiError("conflict", "You can't unlink your only wallet");
    const r = await ctx.db.query("delete from account_wallets where address = $1 and account_id = $2 returning address", [params.address.toLowerCase(), p!.actorId]);
    if (!r.length) throw new ApiError("not_found", "That wallet isn't linked to this account");
    await ctx.db.query(
      "update accounts set primary_address = (select address from account_wallets where account_id = $1 order by verified_at limit 1) where id = $1 and primary_address = $2",
      [p!.actorId, params.address.toLowerCase()],
    );
    return { ok: true };
  });
}
