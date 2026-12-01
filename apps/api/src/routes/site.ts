// Site settings an operator edits from /admin with one password: today, the contract address (CA) shown in the
// landing hero. The password is never stored: ADMIN_PASSWORD_HASH holds scrypt$<salt hex>$<hash hex>. A good
// password gives a signed, httpOnly cookie for 12 hours; logins are rate limited per IP.
import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { rateLimit } from "../abuse";
import type { Ctx } from "../context";
import { route } from "../http";
import { ApiError, ipIdentityKey } from "../util";

const COOKIE = "hollow_admin";
const TTL_S = 12 * 3600;
// an EVM address (0x + 40 hex) or a base58 address (Solana and the like); empty clears it
const CA = z.string().trim().max(64).refine((s) => s === "" || /^0x[0-9a-fA-F]{40}$/.test(s) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s), "not a contract address");

export function hashPassword(pw: string, salt: Buffer) {
  return `scrypt$${salt.toString("hex")}$${scryptSync(pw, salt, 32).toString("hex")}`;
}
function passwordOk(stored: string, pw: string) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "hex");
  if (!want.length) return false;
  return timingSafeEqual(want, scryptSync(pw, Buffer.from(salt, "hex"), want.length));
}
const sign = (ctx: Ctx, exp: number) => createHmac("sha256", ctx.cfg.SESSION_SECRET).update(`site-admin:${exp}`).digest("hex");
function isAdmin(ctx: Ctx, req: FastifyRequest) {
  const [exp, mac] = (req.cookies?.[COOKIE] ?? "").split(".");
  const n = Number(exp);
  if (!n || !mac || n < Date.now() / 1000) return false;
  const want = Buffer.from(sign(ctx, n), "hex"), got = Buffer.from(mac, "hex");
  return want.length === got.length && timingSafeEqual(want, got);
}
/** Cookie-authenticated writes must come from one of our own pages. */
function sameOrigin(ctx: Ctx, req: FastifyRequest) {
  const o = req.headers.origin;
  if (o && !ctx.cfg.PUBLIC_ORIGINS.includes(o)) throw new ApiError("forbidden", "Cross-site request refused");
}
const cookieOpts = (ctx: Ctx) => ({ httpOnly: true, sameSite: "strict" as const, path: "/", secure: ctx.cfg.NODE_ENV === "production" });

async function readSite(ctx: Ctx) {
  const rows = await ctx.db.query<{ key: string; value: string; updated_at: Date }>("select key, value, updated_at from site_settings where key = any($1)", [["hero_ca", "hero_ca_label"]]);
  const get = (k: string) => rows.find((r) => r.key === k);
  return { ca: get("hero_ca")?.value || null, label: get("hero_ca_label")?.value || "CA", updated_at: get("hero_ca")?.updated_at ?? null };
}

export function siteRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, { method: "GET", url: "/api/site", summary: "Public site settings (the CA shown in the hero)", tags: ["status"], auth: "none" }, async () => readSite(ctx));

  route(app, ctx, {
    method: "POST", url: "/api/site-admin/login", summary: "Sign in to /admin with the admin password", tags: ["admin"], auth: "none", hidden: true,
    body: z.object({ password: z.string().min(1).max(200) }),
  }, async ({ req, reply, body }) => {
    sameOrigin(ctx, req);
    await rateLimit(ctx.db, `site-admin:${ipIdentityKey(ctx, req.ip)}`, 5); // never the raw IP
    const stored = ctx.cfg.ADMIN_PASSWORD_HASH;
    if (!stored) throw new ApiError("forbidden", "Admin sign-in is not set up on this deployment");
    if (!passwordOk(stored, body.password)) throw new ApiError("unauthenticated", "Wrong password");
    const exp = Math.floor(Date.now() / 1000) + TTL_S;
    reply.setCookie(COOKIE, `${exp}.${sign(ctx, exp)}`, { ...cookieOpts(ctx), maxAge: TTL_S });
    return { ok: true, expires_at: new Date(exp * 1000).toISOString() };
  });

  route(app, ctx, { method: "POST", url: "/api/site-admin/logout", summary: "Sign out of /admin", tags: ["admin"], auth: "none", hidden: true }, async ({ req, reply }) => {
    sameOrigin(ctx, req);
    reply.clearCookie(COOKIE, cookieOpts(ctx));
    return { ok: true };
  });

  route(app, ctx, { method: "GET", url: "/api/site-admin/me", summary: "Whether this browser is signed in to /admin", tags: ["admin"], auth: "none", hidden: true }, async ({ req }) => ({ admin: isAdmin(ctx, req) }));

  route(app, ctx, {
    method: "PUT", url: "/api/site-admin/ca", summary: "Set or clear the CA shown in the landing hero", tags: ["admin"], auth: "none", hidden: true,
    body: z.object({ ca: CA, label: z.string().trim().max(24).optional() }),
  }, async ({ req, body }) => {
    sameOrigin(ctx, req);
    if (!isAdmin(ctx, req)) throw new ApiError("unauthenticated", "Sign in to /admin first");
    const set = (k: string, v: string) => ctx.db.query("insert into site_settings (key, value, updated_at) values ($1, $2, now()) on conflict (key) do update set value = excluded.value, updated_at = now()", [k, v]);
    await set("hero_ca", body.ca);
    if (body.label !== undefined) await set("hero_ca_label", body.label || "CA");
    return readSite(ctx);
  });
}
