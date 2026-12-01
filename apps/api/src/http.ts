// Route registry: every route declares its zod schemas once; they validate the request AND produce /openapi.json.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Hex } from "viem";
import { keyFromRaw, requirePerm, sessionAccountId, type ApiKeyRow, type Perm } from "@hollow/auth";
import { getAccount } from "@hollow/ledger";
import { ApiError } from "@hollow/shared";
import type { Ctx } from "./context";

export const SESSION_COOKIE = "hollow_session";
export const TRIAL_COOKIE = "hollow_trial";
/** Cookie names from before the renames (Veil, then Static). Still read (so nobody is signed out or gets a new trial), never set. */
export const LEGACY_COOKIES: Record<string, string> = { static_session: SESSION_COOKIE, static_trial: TRIAL_COOKIE, veil_session: SESSION_COOKIE, veil_trial: TRIAL_COOKIE };

export type Auth = "none" | "session" | "key" | "any";
export type Principal =
  | { kind: "session"; accountId: string; actorId: string; address: Hex | null }
  | { kind: "key"; accountId: string; actorId: string; key: ApiKeyRow };

type Spec = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  summary: string;
  tags: string[];
  auth: Auth;
  body?: z.ZodType;
  query?: z.ZodType;
  /** Permission needed when acting for an org via X-Hollow-Account. */
  perm?: Perm;
  hidden?: boolean;
};
export type Handler<B, Qy> = (r: { req: FastifyRequest; reply: FastifyReply; body: B; query: Qy; p: Principal | null; params: Record<string, string> }) => unknown;

const registry: Spec[] = [];

export function route<B = unknown, Qy = unknown>(app: FastifyInstance, ctx: Ctx, spec: Spec & { body?: z.ZodType<B>; query?: z.ZodType<Qy> }, h: Handler<B, Qy>) {
  if (!registry.some((s) => s.method === spec.method && s.url === spec.url)) registry.push(spec);
  app.route({
    method: spec.method,
    url: spec.url,
    handler: async (req, reply) => {
      const p = spec.auth === "none" ? await principalOf(ctx, req, false) : await principalOf(ctx, req, true, spec.auth);
      if (p && spec.perm) await actAs(ctx, req, p, spec.perm);
      const body = spec.body ? parse(spec.body, req.body ?? {}) : (req.body as B);
      const query = spec.query ? parse(spec.query, req.query ?? {}) : (req.query as Qy);
      return h({ req, reply, body, query, p, params: req.params as Record<string, string> });
    },
  });
}

export function parse<T>(s: z.ZodType<T>, v: unknown): T {
  const r = s.safeParse(v);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new ApiError("invalid_request", `${i.path.join(".") || "body"}: ${i.message}`, { param: i.path.join(".") || null });
  }
  return r.data;
}

/** Who is calling. Bearer API key wins over the session cookie. */
export async function principalOf(ctx: Ctx, req: FastifyRequest, required: boolean, auth: Auth = "any"): Promise<Principal | null> {
  const h = req.headers.authorization;
  const bearer = h?.startsWith("Bearer ") ? h.slice(7).trim() : (req.headers["x-api-key"] as string | undefined);
  if (bearer && auth !== "session") {
    const k = await keyFromRaw(ctx.db, bearer, ctx.cfg.KEY_PEPPER);
    if (k === "invalid") throw new ApiError("invalid_key", "Invalid, revoked or expired API key");
    return { kind: "key", accountId: k.account_id, actorId: k.created_by, key: k };
  }
  if (auth !== "key") {
    const token = req.cookies?.[SESSION_COOKIE];
    const id = await sessionAccountId(ctx.db, token);
    if (id) {
      const a = await getAccount(ctx.db, id);
      return { kind: "session", accountId: id, actorId: id, address: (a?.primary_address as Hex | null) ?? null };
    }
  }
  if (required) throw new ApiError("unauthenticated", auth === "key" ? "Send an API key: Authorization: Bearer <key>" : "Sign in first");
  return null;
}

/** Session users may act for an org they belong to (X-Hollow-Account: <org id>), within their role. */
export async function actAs(ctx: Ctx, req: FastifyRequest, p: Principal, perm: Perm) {
  // X-Static-Account is the header's name from before the rename; still accepted
  const target = (req.headers["x-hollow-account"] ?? req.headers["x-static-account"]) as string | undefined;
  if (p.kind === "key") {
    if (target && target !== p.accountId) throw new ApiError("forbidden", "An API key only acts for its own account");
    return;
  }
  if (!target || target === p.actorId) return;
  if (!/^[0-9a-f-]{36}$/i.test(target)) throw new ApiError("invalid_request", "X-Hollow-Account must be an account id");
  await requirePerm(ctx.db, p.actorId, target, perm);
  p.accountId = target;
}

export const USD = z.union([z.string(), z.number()]).transform((v) => String(v)).refine((v) => /^\d+(\.\d{1,6})?$/.test(v), "a USD amount like 12.50");

export function openapi(ctx: Ctx) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const s of registry) {
    if (s.hidden) continue;
    const path = s.url.replace(/:([A-Za-z_]+)/g, "{$1}");
    const params = [...s.url.matchAll(/:([A-Za-z_]+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }));
    if (s.query) {
      const js = z.toJSONSchema(s.query, { io: "input", unrepresentable: "any" }) as { properties?: Record<string, unknown>; required?: string[] };
      for (const [name, schema] of Object.entries(js.properties ?? {})) params.push({ name, in: "query", required: (js.required ?? []).includes(name), schema } as never);
    }
    (paths[path] ??= {})[s.method.toLowerCase()] = {
      summary: s.summary,
      tags: s.tags,
      parameters: params.length ? params : undefined,
      security: s.auth === "none" ? [] : s.auth === "key" ? [{ apiKey: [] }] : s.auth === "session" ? [{ session: [] }] : [{ apiKey: [] }, { session: [] }],
      requestBody: s.body ? { required: true, content: { "application/json": { schema: z.toJSONSchema(s.body, { io: "input", unrepresentable: "any" }) } } } : undefined,
      responses: { 200: { description: "OK" }, default: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } } },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: `${ctx.cfg.PROJECT_NAME} API`, version: ctx.cfg.BUILD_SHA || "dev" },
    paths,
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer" }, session: { type: "apiKey", in: "cookie", name: SESSION_COOKIE } },
      schemas: {
        Error: { type: "object", properties: { error: { type: "object", properties: { message: { type: "string" }, type: { type: "string" }, code: { type: "string" } }, required: ["message", "type", "code"] } } },
      },
    },
  };
}
