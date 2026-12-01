// One fetch wrapper for the whole UI. Same-origin (Next proxies /api and /v1), cookies included, the org
// being acted as sent in X-Hollow-Account, and the API's error shape turned into ApiError.
import type { paths } from "./schema";
import type { ApiErrorBody } from "./types";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly param?: string, readonly body?: unknown) { super(message); }
  get isAuth() { return this.status === 401; }
  get isFrozen() { return this.status === 403 && /frozen/i.test(this.message); }
}

let actingAs: string | null = null;
export const setActingAs = (id: string | null) => { actingAs = id; };
export const getActingAs = () => actingAs;

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
/** Request body type from the OpenAPI document, where it has one. */
export type BodyOf<P extends keyof paths, M extends Lowercase<Method>> =
  paths[P] extends Record<M, { requestBody?: { content: { "application/json": infer B } } }> ? B : never;

export function headers(extra: Record<string, string> = {}): Record<string, string> {
  return { ...(actingAs ? { "x-hollow-account": actingAs } : {}), ...extra };
}

export async function toApiError(r: Response): Promise<ApiError> {
  const j = (await r.json().catch(() => null)) as Partial<ApiErrorBody> | { error?: string } | null;
  const e = j && typeof j.error === "object" ? j.error : null;
  const msg = e?.message ?? (typeof j?.error === "string" ? j.error : r.status === 402 ? "Payment required" : r.statusText || "Request failed");
  return new ApiError(r.status, e?.code ?? `http_${r.status}`, msg, e?.param, j);
}

export async function api<T>(method: Method, path: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  const r = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: headers({ ...(body === undefined ? {} : { "content-type": "application/json" }), ...extra }),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw await toApiError(r);
  return (await r.json()) as T;
}

export const get = <T>(path: string) => api<T>("GET", path);
export const post = <T>(path: string, body?: unknown, extra?: Record<string, string>) => api<T>("POST", path, body ?? {}, extra);
export const patch = <T>(path: string, body: unknown) => api<T>("PATCH", path, body);
export const put = <T>(path: string, body: unknown) => api<T>("PUT", path, body);
export const del = <T>(path: string) => api<T>("DELETE", path);
