import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import { ApiError, isApiError, M, metrics, randomId, safeEqualHex, sha256 } from "@hollow/shared";
import type { Ctx } from "./context";
import { LEGACY_COOKIES, openapi } from "./http";
import { authRoutes } from "./routes/auth";
import { accountRoutes } from "./routes/account";
import { gatewayRoutes } from "./routes/gateway";
import { trialRoutes } from "./routes/trial";
import { statusRoutes } from "./routes/status";
import { withdrawalRoutes } from "./routes/withdrawals";
import { mediaRoutes } from "./routes/media";
import { rewardsRoutes } from "./routes/rewards";
import { orgRoutes } from "./routes/orgs";
import { adminRoutes } from "./routes/admin";
import { promoRoutes } from "./routes/promo";
import { siteRoutes } from "./routes/site";
import { sealedRoutes } from "./routes/sealed";
import { webhookRoutes } from "./routes/webhooks";

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

export async function buildServer(ctx: Ctx): Promise<FastifyInstance> {
  const app = Fastify({
    logger: false,
    bodyLimit: 12 * 1024 * 1024,
    genReqId: () => randomId("req", 8),
    trustProxy: process.env.TRUST_PROXY === "1",
    routerOptions: { ignoreTrailingSlash: true },
  });
  app.setReplySerializer(json);
  await app.register(cookie);

  const origins = new Set(ctx.cfg.PUBLIC_ORIGINS);
  app.addHook("onRequest", async (req, reply) => {
    (req as { t0?: number }).t0 = performance.now();
    // a cookie set before the rename counts as the new one until it expires or the user signs out
    if (req.cookies) for (const [old, now] of Object.entries(LEGACY_COOKIES)) if (req.cookies[old] && !req.cookies[now]) req.cookies[now] = req.cookies[old];
    const origin = req.headers.origin;
    const isV1 = req.url.startsWith("/v1/");
    if (origin && origins.has(origin)) {
      reply.header("access-control-allow-origin", origin).header("access-control-allow-credentials", "true").header("vary", "Origin");
    } else if (isV1) {
      reply.header("access-control-allow-origin", "*"); // API-key calls from anywhere, never with cookies
    }
    if (req.method === "OPTIONS") {
      reply
        .header("access-control-allow-methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS")
        .header("access-control-allow-headers", "authorization,content-type,x-api-key,x-payment,x-hollow-account,anthropic-version")
        .header("access-control-expose-headers", "x-hollow-call-id,x-hollow-cost-micro,x-hollow-receipt-leaf,x-payment-response")
        .header("access-control-max-age", "600");
      return reply.code(204).send();
    }
    // CSRF: browser writes that ride the session cookie must come from one of our origins
    if (req.method !== "GET" && req.cookies && /(?:hollow|static|veil)_session=/.test(req.headers.cookie ?? "") && !req.headers.authorization && origin && !origins.has(origin))
      throw new ApiError("forbidden", "Cross-site request refused");
  });
  app.addHook("onSend", async (req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff").header("referrer-policy", "no-referrer").header("x-frame-options", "DENY").header("x-request-id", req.id);
    if (req.url.startsWith("/api/")) reply.header("cache-control", "no-store");
    return payload;
  });
  app.addHook("onResponse", async (req, reply) => {
    const route = req.routeOptions.url ?? "unknown";
    M.requests.inc({ route, status: String(reply.statusCode) });
    M.latency.observe({ route }, (performance.now() - ((req as { t0?: number }).t0 ?? performance.now())) / 1000);
  });

  app.setErrorHandler((err, req, reply) => {
    if (isApiError(err)) {
      if (err.code === "rate_limited") reply.header("retry-after", String(err.extra?.retry_after_seconds ?? 1));
      // x402 clients expect exactly { x402Version, error, accepts }
      if (err.code === "payment_required" && err.extra?.accepts) return reply.code(402).type("application/json").send(json({ x402Version: 1, error: err.message, accepts: err.extra.accepts }));
      return reply.code(err.status).type("application/json").send(json(err.toJSON()));
    }
    const e = err as { statusCode?: number; code?: string; message: string };
    if (e.code === "22P02") return reply.code(400).send(new ApiError("invalid_request", "Malformed id").toJSON());
    if (e.statusCode === 413) return reply.code(413).send(new ApiError("invalid_request", "Request body too large").toJSON());
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send(new ApiError("invalid_request", e.message).toJSON());
    ctx.log.error("unhandled", { reqId: req.id, url: req.url, err: e.message });
    return reply.code(500).send(new ApiError("internal", `Something went wrong (request ${req.id})`).toJSON());
  });
  app.setNotFoundHandler((req, reply) => reply.code(404).send(new ApiError("not_found", `No route ${req.method} ${req.url.split("?")[0]}`).toJSON()));

  app.get("/openapi.json", async () => openapi(ctx));
  app.get("/metrics", async (req, reply) => {
    const tok = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (ctx.cfg.METRICS_TOKEN ? !safeEqualHex(sha256(tok), sha256(ctx.cfg.METRICS_TOKEN)) : ctx.cfg.NODE_ENV === "production")
      throw new ApiError("not_found", "Not found");
    return reply.type("text/plain; version=0.0.4").send(metrics.render());
  });

  for (const r of [authRoutes, accountRoutes, gatewayRoutes, trialRoutes, statusRoutes, withdrawalRoutes, mediaRoutes, rewardsRoutes, orgRoutes, adminRoutes, promoRoutes, sealedRoutes, webhookRoutes, siteRoutes])
    r(app, ctx);
  return app;
}
