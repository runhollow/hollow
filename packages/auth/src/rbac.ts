import type { Q } from "@hollow/db";
import { ApiError } from "@hollow/shared";

export type OrgRole = "owner" | "admin" | "developer" | "billing" | "viewer";
export type Perm = "keys:write" | "keys:read" | "usage:read" | "billing:read" | "billing:withdraw" | "members:write" | "webhooks:write" | "inference";

const ROLE_PERMS: Record<OrgRole, Perm[]> = {
  owner: ["keys:write", "keys:read", "usage:read", "billing:read", "billing:withdraw", "members:write", "webhooks:write", "inference"],
  admin: ["keys:write", "keys:read", "usage:read", "billing:read", "members:write", "webhooks:write", "inference"],
  developer: ["keys:write", "keys:read", "usage:read", "inference"],
  billing: ["billing:read", "billing:withdraw", "usage:read"],
  viewer: ["usage:read", "keys:read"],
};
export const can = (role: OrgRole, p: Perm) => ROLE_PERMS[role].includes(p);

/**
 * May `actorId` act on `targetAccountId` with permission `p`? Your own personal account: always.
 * An org: only through your membership role.
 */
export async function requirePerm(q: Q, actorId: string, targetAccountId: string, p: Perm): Promise<OrgRole | "self"> {
  if (actorId === targetAccountId) return "self";
  const m = await q.one<{ role: OrgRole }>("select role from org_members where org_id = $1 and member_id = $2", [targetAccountId, actorId]);
  if (!m || !can(m.role, p)) throw new ApiError("forbidden", `You need the ${p} permission on this account`);
  return m.role;
}

export type AdminRole = "superadmin" | "operator" | "reviewer";
const ADMIN_PERMS: Record<AdminRole, string[]> = {
  superadmin: ["*"],
  operator: ["models", "flags", "providers", "epochs", "promo", "read"],
  reviewer: ["deposits", "inflows", "read"],
};
export async function requireAdmin(q: Q, address: string | null, perm: string): Promise<AdminRole> {
  if (!address) throw new ApiError("unauthenticated", "Sign in as an admin");
  const r = await q.one<{ role: AdminRole }>("select role from admins where address = $1", [address.toLowerCase()]);
  if (!r || !(ADMIN_PERMS[r.role].includes("*") || ADMIN_PERMS[r.role].includes(perm))) throw new ApiError("forbidden", `Admin permission "${perm}" required`);
  return r.role;
}

export async function audit(q: Q, actor: string, action: string, target: string | null, before?: unknown, after?: unknown) {
  const j = (v: unknown) => (v === undefined ? null : JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));
  await q.query("insert into audit_log (actor, action, target, before, after) values ($1,$2,$3,$4,$5)", [actor, action, target, j(before), j(after)]);
}
