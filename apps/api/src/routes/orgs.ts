// Organizations: a shared balance with members by role. Members act for the org with X-Hollow-Account: <org id>.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { audit, requirePerm, type OrgRole } from "@hollow/auth";
import { createOrg, upsertAccountByWallet } from "@hollow/ledger";
import type { Ctx } from "../context";
import { route } from "../http";
import { ApiError } from "../util";

const ROLE = z.enum(["owner", "admin", "developer", "billing", "viewer"]);
const ADDR = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

export function orgRoutes(app: FastifyInstance, ctx: Ctx) {
  const roleOf = async (orgId: string, memberId: string) =>
    (await ctx.db.one<{ role: OrgRole }>("select role from org_members where org_id = $1 and member_id = $2", [orgId, memberId]))?.role ?? null;
  const owners = async (orgId: string) => Number((await ctx.db.one<{ n: bigint }>("select count(*) n from org_members where org_id = $1 and role = 'owner'", [orgId]))!.n);

  route(app, ctx, { method: "POST", url: "/api/orgs", summary: "Create an organization (you become its owner)", tags: ["orgs"], auth: "session", body: z.object({ name: z.string().min(1).max(80) }) }, async ({ p, body }) => {
    const org = await ctx.db.tx((q) => createOrg(q, p!.actorId, body.name));
    await audit(ctx.db, p!.actorId, "org.create", org.id, undefined, { name: body.name });
    return { id: org.id, name: org.name, role: "owner" };
  });

  route(app, ctx, { method: "GET", url: "/api/orgs", summary: "Organizations you belong to", tags: ["orgs"], auth: "session" }, async ({ p }) => ({
    data: await ctx.db.query("select o.id, o.name, m.role, o.created_at from org_members m join accounts o on o.id = m.org_id where m.member_id = $1 order by o.created_at", [p!.actorId]),
  }));

  route(app, ctx, { method: "GET", url: "/api/orgs/:id/members", summary: "Members and roles", tags: ["orgs"], auth: "session" }, async ({ p, params }) => {
    if (!(await roleOf(params.id, p!.actorId))) throw new ApiError("not_found", "No such organization");
    return {
      data: await ctx.db.query(
        `select m.member_id as account_id, m.role, m.created_at, a.primary_address as address from org_members m join accounts a on a.id = m.member_id where m.org_id = $1 order by m.created_at`,
        [params.id]),
    };
  });

  route(app, ctx, { method: "POST", url: "/api/orgs/:id/members", summary: "Add a member by wallet address", tags: ["orgs"], auth: "session", body: z.object({ address: ADDR, role: ROLE }) }, async ({ p, params, body }) => {
    const mine = await requirePerm(ctx.db, p!.actorId, params.id, "members:write");
    if (body.role === "owner" && mine !== "owner") throw new ApiError("forbidden", "Only an owner can add an owner");
    const member = await ctx.db.tx((q) => upsertAccountByWallet(q, body.address));
    if (member.id === params.id) throw new ApiError("invalid_request", "An organization can't be its own member");
    await ctx.db.query("insert into org_members (org_id, member_id, role) values ($1,$2,$3) on conflict (org_id, member_id) do update set role = excluded.role", [params.id, member.id, body.role]);
    await audit(ctx.db, p!.actorId, "org.member.add", params.id, undefined, { member: member.id, role: body.role });
    return { account_id: member.id, role: body.role };
  });

  route(app, ctx, { method: "PATCH", url: "/api/orgs/:id/members/:memberId", summary: "Change a member's role", tags: ["orgs"], auth: "session", body: z.object({ role: ROLE }) }, async ({ p, params, body }) => {
    const mine = await requirePerm(ctx.db, p!.actorId, params.id, "members:write");
    const cur = await roleOf(params.id, params.memberId);
    if (!cur) throw new ApiError("not_found", "Not a member");
    if ((cur === "owner" || body.role === "owner") && mine !== "owner") throw new ApiError("forbidden", "Only an owner can change owners");
    if (cur === "owner" && body.role !== "owner" && (await owners(params.id)) <= 1) throw new ApiError("conflict", "An organization needs at least one owner");
    await ctx.db.query("update org_members set role = $3 where org_id = $1 and member_id = $2", [params.id, params.memberId, body.role]);
    await audit(ctx.db, p!.actorId, "org.member.role", params.id, { member: params.memberId, role: cur }, { role: body.role });
    return { account_id: params.memberId, role: body.role };
  });

  route(app, ctx, { method: "DELETE", url: "/api/orgs/:id/members/:memberId", summary: "Remove a member (or leave)", tags: ["orgs"], auth: "session" }, async ({ p, params }) => {
    const self = params.memberId === p!.actorId;
    const mine = self ? await roleOf(params.id, p!.actorId) : await requirePerm(ctx.db, p!.actorId, params.id, "members:write");
    const cur = await roleOf(params.id, params.memberId);
    if (!cur || !mine) throw new ApiError("not_found", "Not a member");
    if (cur === "owner" && !self && mine !== "owner") throw new ApiError("forbidden", "Only an owner can remove an owner");
    if (cur === "owner" && (await owners(params.id)) <= 1) throw new ApiError("conflict", "An organization needs at least one owner");
    await ctx.db.tx(async (q) => {
      await q.query("delete from org_members where org_id = $1 and member_id = $2", [params.id, params.memberId]);
      // keys a removed member made for the org stop working with them
      await q.query("update api_keys set revoked_at = now() where account_id = $1 and created_by = $2 and revoked_at is null", [params.id, params.memberId]);
    });
    await audit(ctx.db, p!.actorId, "org.member.remove", params.id, { member: params.memberId, role: cur });
    return { ok: true };
  });
}
