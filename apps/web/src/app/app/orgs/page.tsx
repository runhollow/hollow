"use client";
import { useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { Empty, ErrorState, Hash, Panel, Rows, ago } from "@/components/ui/bits";
import { toast, toastError } from "@/components/ui/toast";
import { del, patch, post } from "@/lib/api/client";
import type { Org, Role } from "@/lib/api/types";
import { useInvalidate, useMe, useMembers, useOrgs } from "@/lib/queries";

const ROLES: [Role, string][] = [
  ["owner", "everything, including withdrawals"], ["admin", "members, keys, webhooks, API use"], ["developer", "keys and API use"], ["billing", "balance and withdrawals"], ["viewer", "usage and keys, read only"],
];
const canManage = (r: Role) => r === "owner" || r === "admin";

function Members({ org }: { org: Org }) {
  const q = useMembers(org.id);
  const me = useMe();
  const inv = useInvalidate();
  const [addr, setAddr] = useState("");
  const [role, setRole] = useState<Role>("developer");
  const mine = me.data?.id;
  const ok = /^0x[0-9a-fA-F]{40}$/.test(addr);
  const act = (f: () => Promise<unknown>, msg: string) => async () => { try { await f(); toast(msg, "ok"); await inv("members", "orgs", "me"); } catch (x) { toastError(x); } };
  return (
    <div className="grid gap-4">
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : (
        <table className="table"><thead><tr><th>Wallet</th><th>Role</th><th>Since</th><th /></tr></thead>
          <tbody>{q.data.data.map((m) => (
            <tr key={m.account_id}>
              <td><Hash v={m.address} a={8} b={6} />{m.account_id === mine && <span className="muted"> · you</span>}</td>
              <td>{canManage(org.role) && m.account_id !== mine ? (
                <select aria-label="Role" className="select" style={{ minHeight: 32, width: "auto" }} value={m.role} onChange={(e) => act(() => patch(`/api/orgs/${org.id}/members/${m.account_id}`, { role: e.target.value }), "Role changed.")()}>{ROLES.map(([r]) => <option key={r} value={r}>{r}</option>)}</select>
              ) : m.role}</td>
              <td className="muted">{ago(m.created_at)}</td>
              <td className="r">{(canManage(org.role) || m.account_id === mine) && <button className="pill pill-sm pill-danger" onClick={act(() => del(`/api/orgs/${org.id}/members/${m.account_id}`), m.account_id === mine ? "You left the organization." : "Member removed.")}>{m.account_id === mine ? "Leave" : "Remove"}</button>}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {canManage(org.role) && (
        <form className="grid sm:grid-cols-[1fr_auto_auto] gap-3 items-end" onSubmit={(e) => { e.preventDefault(); if (ok) act(() => post(`/api/orgs/${org.id}/members`, { address: addr, role }), "Member added.")().then(() => setAddr("")); }}>
          <label className="field"><span className="field-label">Add by wallet address</span><input className="input" value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="0x…" aria-invalid={addr !== "" && !ok} /></label>
          <label className="field"><span className="field-label">Role</span><select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map(([r, d]) => <option key={r} value={r}>{r}, {d}</option>)}</select></label>
          <button className="pill pill-primary" disabled={!ok}>Add</button>
        </form>
      )}
    </div>
  );
}

export default function Orgs() {
  const q = useOrgs();
  const inv = useInvalidate();
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <PageTitle title="Organizations">An organization has its own balance, keys and webhooks. Members act for it by choosing it in the account switcher; every charge records which member made it.</PageTitle>
      <Panel title="New organization">
        <form className="flex flex-wrap gap-3 items-end" onSubmit={async (e) => { e.preventDefault(); try { await post("/api/orgs", { name }); toast("Organization created. Switch to it from the top of the sidebar.", "ok"); setName(""); await inv("orgs", "me"); } catch (x) { toastError(x); } }}>
          <label className="field grow max-w-md"><span className="field-label">Name</span><input className="input" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme research" /></label>
          <button className="pill pill-primary" disabled={!name.trim()}>Create</button>
        </form>
      </Panel>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={2} /> : q.data.data.length === 0 ? <Panel><Empty title="You're not in any organization" /></Panel> : q.data.data.map((o) => (
        <Panel key={o.id} title={o.name} aside={<span className="flex items-center gap-2"><span className="chip">{o.role}</span><button className="pill pill-sm" aria-expanded={open === o.id} onClick={() => setOpen(open === o.id ? null : o.id)}>{open === o.id ? "Hide members" : "Members"}</button></span>}>
          {open === o.id ? <Members org={o} /> : <p className="muted"><code>{o.id}</code>{o.created_at && <> · created {ago(o.created_at)}</>}</p>}
        </Panel>
      ))}
    </>
  );
}
