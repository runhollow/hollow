"use client";
// Operator console. Every action here is audited server-side; the page only offers what the API's
// admin permissions allow (a reviewer sees the queues, a superadmin sees everything).
import { useState } from "react";
import { Tabs } from "radix-ui";
import { PageTitle } from "@/components/app/shell";
import { Copy, Empty, ErrorState, Hash, Money, Panel, Rows, Stat, StatusChip, ago, when } from "@/components/ui/bits";
import { Dialog } from "@/components/ui/dialog";
import { toast, toastError } from "@/components/ui/toast";
import { patch, post, put } from "@/lib/api/client";
import type { Model, PromoCode } from "@/lib/api/types";
import { explorerTx } from "@/lib/chains";
import { useAdminAudit, useAdminCodes, useAdminDead, useAdminDeposits, useAdminInflows, useAdminOverview, useInvalidate, useModels } from "@/lib/queries";

const USD = /^\d+(\.\d{1,6})?$/;
const tab = "pill pill-sm data-[state=active]:bg-[var(--accent)] data-[state=active]:text-[var(--accent-ink)]";

function useAct() {
  const inv = useInvalidate();
  return (f: () => Promise<unknown>, msg: string) => async () => { try { await f(); toast(msg, "ok"); await inv("admin", "models"); return true; } catch (x) { toastError(x); return false; } };
}

function Overview() {
  const q = useAdminOverview();
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Rows n={3} />;
  const o = q.data;
  return (
    <div className="grid gap-6">
      {!o.ledger.ok && <div role="alert" className="panel p-4" style={{ borderColor: "var(--bad)" }}><b style={{ color: "var(--bad)" }}>Ledger check failed.</b> {o.ledger.unbalanced} unbalanced transactions, {o.ledger.drift} balance drifts, {o.ledger.negative} negative balances. Freeze payouts and investigate before anything else.</div>}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-px" style={{ background: "var(--line)" }}>
        <Stat label="Ledger" value={o.ledger.ok ? "balanced" : "check failed"} tone={o.ledger.ok ? "ok" : "bad"} />
        <Stat label="Review queue" value={`${o.review.deposits + o.review.inflows}`} sub={`${o.review.deposits} deposits · ${o.review.inflows} inflows`} tone={o.review.deposits + o.review.inflows ? "warn" : undefined} />
        <Stat label="Dead jobs" value={`${o.dead_jobs}`} tone={o.dead_jobs ? "warn" : undefined} />
        <Stat label="Open holds" value={`${o.open_holds}`} sub="calls in flight" />
      </div>
      <table className="table"><thead><tr><th>Platform account</th><th className="r">Total</th></tr></thead>
        <tbody>{Object.entries(o.platform).map(([k, v]) => <tr key={k}><td>{k.replace(/_/g, " ")}</td><td className="r"><Money v={v} /></td></tr>)}</tbody>
      </table>
    </div>
  );
}

function Deposits() {
  const [status, setStatus] = useState("review");
  const q = useAdminDeposits(status);
  const act = useAct();
  const [approving, setApproving] = useState<string | null>(null);
  const [usd, setUsd] = useState("");
  return (
    <div className="grid gap-4">
      <div className="flex gap-2">{["review", "credited", "orphaned", "rejected"].map((s) => <button key={s} className={`pill pill-sm ${status === s ? "pill-primary" : ""}`} onClick={() => setStatus(s)}>{s}</button>)}</div>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : q.data.data.length === 0 ? <Empty title={`No ${status} deposits`} /> : (
        <div className="overflow-x-auto"><table className="table" style={{ minWidth: 820 }}>
          <thead><tr><th>Seen</th><th>Chain</th><th>Tx</th><th>Token</th><th className="r">Raw amount</th><th>Account</th><th>Status</th><th /></tr></thead>
          <tbody>{q.data.data.map((d) => (
            <tr key={d.id}><td className="muted">{ago(d.created_at)}</td><td>{d.chain_id}</td><td><Hash v={d.tx_hash} href={explorerTx(d.chain_id, d.tx_hash)} /></td><td><Hash v={d.token} /></td><td className="r num">{d.amount_raw}</td>
              <td>{d.account_id ? <code>{d.account_id.slice(0, 8)}</code> : <span className="muted">none</span>}</td><td><StatusChip s={d.status} /></td>
              <td className="whitespace-nowrap">{d.status === "review" && <><button className="pill pill-sm pill-primary" onClick={() => { setApproving(d.id); setUsd(""); }}>Approve</button> <button className="pill pill-sm pill-danger" onClick={act(() => post(`/api/admin/deposits/${d.id}/reject`), "Deposit rejected.")}>Reject</button></>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {approving && (
        <Dialog open onOpenChange={(o) => !o && setApproving(null)} title="Credit this deposit" description="Set the USD value to credit. This is recorded in the audit log.">
          <label className="field"><span className="field-label">USD</span><input className="input num" value={usd} onChange={(e) => setUsd(e.target.value.trim())} aria-invalid={usd !== "" && !USD.test(usd)} /></label>
          <button className="pill pill-primary justify-self-start" disabled={!USD.test(usd)} onClick={async () => { if (await act(() => post(`/api/admin/deposits/${approving}/approve`, { usd }), "Deposit credited.")()) setApproving(null); }}>Credit ${usd || "0"}</button>
        </Dialog>
      )}
    </div>
  );
}

function Inflows() {
  const q = useAdminInflows();
  const act = useAct();
  const [assign, setAssign] = useState<string | null>(null);
  const [acct, setAcct] = useState("");
  const [usd, setUsd] = useState("");
  const uuid = /^[0-9a-f-]{36}$/i.test(acct);
  return (
    <>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : q.data.data.length === 0 ? <Empty title="No unmatched transfers" /> : (
        <div className="overflow-x-auto"><table className="table" style={{ minWidth: 760 }}>
          <thead><tr><th>Seen</th><th>Chain</th><th>Tx</th><th>From</th><th className="r">Raw amount</th><th>Why</th><th /></tr></thead>
          <tbody>{q.data.data.map((i) => (
            <tr key={i.id}><td className="muted">{ago(i.created_at)}</td><td>{i.chain_id}</td><td><Hash v={i.tx_hash} href={explorerTx(i.chain_id, i.tx_hash)} /></td><td>{i.from_address ? <Hash v={i.from_address} /> : "—"}</td><td className="r num">{i.amount_raw}</td><td className="muted">{i.reason ?? "—"}</td>
              <td><button className="pill pill-sm" onClick={() => { setAssign(i.id); setAcct(""); setUsd(""); }}>Assign</button></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {assign && (
        <Dialog open onOpenChange={(o) => !o && setAssign(null)} title="Credit to an account">
          <label className="field"><span className="field-label">Account ID</span><input className="input" value={acct} onChange={(e) => setAcct(e.target.value.trim())} aria-invalid={acct !== "" && !uuid} /></label>
          <label className="field"><span className="field-label">USD</span><input className="input num" value={usd} onChange={(e) => setUsd(e.target.value.trim())} /></label>
          <button className="pill pill-primary justify-self-start" disabled={!uuid || !USD.test(usd)} onClick={async () => { if (await act(() => post(`/api/admin/inflows/${assign}/assign`, { account_id: acct, usd }), "Transfer credited.")()) setAssign(null); }}>Credit</button>
        </Dialog>
      )}
    </>
  );
}

function Accounts() {
  const act = useAct();
  const [acct, setAcct] = useState("");
  const [reason, setReason] = useState("");
  const [usd, setUsd] = useState("");
  const [preason, setPreason] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const uuid = /^[0-9a-f-]{36}$/i.test(acct);
  return (
    <div className="grid gap-6 max-w-2xl">
      <label className="field"><span className="field-label">Account ID</span><input className="input" value={acct} onChange={(e) => setAcct(e.target.value.trim())} placeholder="uuid, from the audit log or a deposit" aria-invalid={acct !== "" && !uuid} /></label>
      <fieldset className="panel p-4 grid gap-3"><legend className="label px-1">Freeze</legend>
        <label className="field"><span className="field-label">Reason</span><input className="input" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <div className="flex gap-2">
          <button className="pill pill-danger" disabled={!uuid} onClick={act(() => post(`/api/admin/accounts/${acct}/freeze`, { frozen: true, reason }), "Account frozen.")}>Freeze</button>
          <button className="pill" disabled={!uuid} onClick={act(() => post(`/api/admin/accounts/${acct}/freeze`, { frozen: false, reason }), "Account unfrozen.")}>Unfreeze</button>
        </div>
      </fieldset>
      <fieldset className="panel p-4 grid gap-3"><legend className="label px-1">Promotional credit</legend>
        <div className="grid sm:grid-cols-[160px_1fr] gap-3">
          <label className="field"><span className="field-label">USD</span><input className="input num" value={usd} onChange={(e) => setUsd(e.target.value.trim())} /></label>
          <label className="field"><span className="field-label">Reason</span><input className="input" minLength={3} maxLength={300} value={preason} onChange={(e) => setPreason(e.target.value)} /></label>
        </div>
        <p className="hint muted" style={{ fontSize: "var(--step-micro)" }}>Idempotency key <code>{key}</code>: sending twice from this form credits once.</p>
        <button className="pill pill-primary justify-self-start" disabled={!uuid || !USD.test(usd) || preason.trim().length < 3} onClick={act(() => post("/api/admin/promo", { account_id: acct, usd, reason: preason, idempotency_key: key }), "Credit granted.")}>Grant ${usd || "0"}</button>
      </fieldset>
    </div>
  );
}

function ModelRow({ m }: { m: Model }) {
  const act = useAct();
  const [edit, setEdit] = useState(false);
  const isUnit = ["image", "video", "audio"].includes(m.hollow.kind);
  const [inp, setInp] = useState(String(m.hollow.price.input_per_1m ?? ""));
  const [out, setOut] = useState(String(m.hollow.price.output_per_1m ?? ""));
  const [unit, setUnit] = useState(String(m.hollow.price.per_unit ?? ""));
  const body = isUnit ? { unit_usd: unit } : { input_per_1m_usd: inp, output_per_1m_usd: out };
  const valid = Object.values(body).every((v) => USD.test(v));
  return (
    <tr>
      <td className="text-strong">{m.hollow.name}<div className="muted" style={{ fontSize: "var(--step-micro)" }}>{m.id} · {m.hollow.kind} · {m.hollow.tier}</div></td>
      <td>{m.hollow.available ? <StatusChip s="live" /> : <StatusChip s="unavailable" />}</td>
      <td className="num">v{m.hollow.price_version}</td>
      <td>{edit ? (
        <div className="flex gap-2 items-center">
          {isUnit ? <input aria-label="Per unit USD" className="input num" style={{ width: 110 }} value={unit} onChange={(e) => setUnit(e.target.value)} /> : <><input aria-label="Input per 1M USD" className="input num" style={{ width: 96 }} value={inp} onChange={(e) => setInp(e.target.value)} /><input aria-label="Output per 1M USD" className="input num" style={{ width: 96 }} value={out} onChange={(e) => setOut(e.target.value)} /></>}
          <button className="pill pill-sm pill-primary" disabled={!valid} onClick={async () => { if (await act(() => post(`/api/admin/models/${m.id}/prices`, body), "New price version published.")()) setEdit(false); }}>Publish</button>
        </div>
      ) : <span className="num">{isUnit ? `$${m.hollow.price.per_unit} / ${m.hollow.unit}` : `$${m.hollow.price.input_per_1m} in · $${m.hollow.price.output_per_1m} out /1M`}</span>}</td>
      <td className="whitespace-nowrap r">
        <button className="pill pill-sm" onClick={() => setEdit(!edit)}>{edit ? "Cancel" : "Price"}</button>{" "}
        <button className="pill pill-sm" onClick={act(() => patch(`/api/admin/models/${m.id}`, { free: !m.hollow.free_trial }), m.hollow.free_trial ? "Removed from the free trial." : "Added to the free trial.")}>{m.hollow.free_trial ? "Trial: on" : "Trial: off"}</button>{" "}
        <button className="pill pill-sm pill-danger" onClick={act(() => patch(`/api/admin/models/${m.id}`, { enabled: false }), "Model disabled.")}>Disable</button>
      </td>
    </tr>
  );
}

function Models() {
  const q = useModels();
  const act = useAct();
  const [id, setId] = useState("");
  const [fk, setFk] = useState("");
  const [fv, setFv] = useState("");
  let parsed: unknown = undefined, bad = false;
  try { parsed = fv === "" ? undefined : JSON.parse(fv); } catch { bad = true; }
  return (
    <div className="grid gap-6">
      <p className="muted">Changing a price publishes a new version; calls already made keep the version they were billed at. Disabled models leave the public list; re-enable by ID below.</p>
      {!q.data ? <Rows n={5} /> : (
        <div className="overflow-x-auto"><table className="table" style={{ minWidth: 900 }}>
          <thead><tr><th>Model</th><th>Hosts</th><th>Price</th><th>Current</th><th /></tr></thead>
          <tbody>{q.data.data.map((m) => <ModelRow key={m.id} m={m} />)}</tbody>
        </table></div>
      )}
      <div className="grid sm:grid-cols-2 gap-6">
        <form className="panel p-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); act(() => patch(`/api/admin/models/${id}`, { enabled: true }), "Model enabled.")(); }}>
          <p className="label">Re-enable a model</p>
          <input aria-label="Model ID" className="input" value={id} onChange={(e) => setId(e.target.value.trim())} placeholder="model id" />
          <button className="pill justify-self-start" disabled={!id}>Enable</button>
        </form>
        <form className="panel p-4 grid gap-3" onSubmit={(e) => { e.preventDefault(); act(() => put(`/api/admin/flags/${encodeURIComponent(fk)}`, { value: parsed }), "Flag set.")(); }}>
          <p className="label">Feature flag</p>
          <input aria-label="Flag key" className="input" value={fk} onChange={(e) => setFk(e.target.value.trim())} placeholder="key" />
          <input aria-label="Flag value as JSON" className="input" value={fv} onChange={(e) => setFv(e.target.value)} placeholder='JSON value, e.g. true or {"limit":5}' aria-invalid={bad} />
          <button className="pill justify-self-start" disabled={!fk || bad || fv === ""}>Set flag</button>
        </form>
      </div>
    </div>
  );
}

function Dead() {
  const q = useAdminDead();
  const act = useAct();
  return q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : q.data.data.length === 0 ? <Empty title="No dead jobs">Jobs that exhaust their retries land here.</Empty> : (
    <table className="table"><thead><tr><th>Job</th><th>Kind</th><th className="r">Attempts</th><th>Last error</th><th>Created</th><th /></tr></thead>
      <tbody>{q.data.data.map((j) => <tr key={j.id}><td><code>{j.id.slice(0, 10)}</code></td><td>{j.kind}</td><td className="r num">{j.attempts}</td><td className="muted break-all">{j.last_error ?? "—"}</td><td className="muted">{ago(j.created_at)}</td><td><button className="pill pill-sm" onClick={act(() => post(`/api/admin/queue/${j.id}/retry`), "Job requeued.")}>Retry</button></td></tr>)}</tbody>
    </table>
  );
}

function Audit() {
  const q = useAdminAudit();
  const [f, setF] = useState("");
  const rows = (q.data?.data ?? []).filter((r) => !f || `${r.action} ${r.actor} ${r.target}`.includes(f));
  return (
    <div className="grid gap-3">
      <input aria-label="Filter" className="input max-w-sm" value={f} onChange={(e) => setF(e.target.value)} placeholder="Filter by action, actor or target" />
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={6} /> : (
        <div className="overflow-auto" style={{ maxHeight: "64vh" }}><table className="table" style={{ minWidth: 820 }}>
          <thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Target</th><th>Change</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}><td className="muted whitespace-nowrap">{when(r.at)}</td><td className="text-strong">{r.action}</td><td><code>{r.actor.slice(0, 8)}</code></td><td><code>{r.target?.slice(0, 12) ?? "—"}</code></td><td className="muted break-all" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--step-micro)" }}>{r.before != null && <>{JSON.stringify(r.before)} → </>}{JSON.stringify(r.after)}</td></tr>)}</tbody>
        </table></div>
      )}
    </div>
  );
}

function Codes() {
  const q = useAdminCodes();
  const act = useAct();
  const [usd, setUsd] = useState("5");
  const [uses, setUses] = useState("1");
  const [days, setDays] = useState("");
  const [note, setNote] = useState("");
  const [minted, setMinted] = useState<string | null>(null);
  const okUses = /^\d+$/.test(uses) && Number(uses) >= 1;
  const okDays = days === "" || (/^\d+$/.test(days) && Number(days) >= 1);
  const mint = act(async () => {
    const r = await post<PromoCode & { code: string }>("/api/admin/codes", { usd, max_uses: Number(uses), expires_days: days ? Number(days) : null, note: note || undefined });
    setMinted(r.code);
  }, "Code created.");
  return (
    <div className="grid gap-6">
      <fieldset className="panel p-4 grid gap-3 max-w-2xl"><legend className="label px-1">New code</legend>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="field"><span className="field-label">USD each</span><input className="input num" value={usd} onChange={(e) => setUsd(e.target.value.trim())} aria-invalid={!USD.test(usd)} /></label>
          <label className="field"><span className="field-label">Uses</span><input className="input num" inputMode="numeric" value={uses} onChange={(e) => setUses(e.target.value.trim())} aria-invalid={!okUses} /><span className="hint">one per account</span></label>
          <label className="field"><span className="field-label">Expires in days</span><input className="input num" inputMode="numeric" placeholder="never" value={days} onChange={(e) => setDays(e.target.value.trim())} aria-invalid={!okDays} /></label>
        </div>
        <label className="field"><span className="field-label">Note</span><input className="input" maxLength={200} placeholder="who it is for" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button className="pill pill-primary justify-self-start" disabled={!USD.test(usd) || Number(usd) <= 0 || !okUses || !okDays} onClick={mint}>Create code</button>
        {minted && (
          <div className="panel p-4 grid gap-2" role="status" style={{ borderColor: "var(--accent)" }}>
            <p className="text-strong num" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--step-lead)" }}>{minted}</p>
            <div className="flex items-center gap-3 flex-wrap"><Copy text={minted} label="Copy code" /><span className="muted" style={{ fontSize: "var(--step-micro)" }}>Shown once. Only a hash is stored, so it can&apos;t be looked up again.</span></div>
          </div>
        )}
      </fieldset>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : q.data.data.length === 0 ? <Empty title="No codes yet">Codes you create show here with how often they were used.</Empty> : (
        <div className="overflow-x-auto"><table className="table" style={{ minWidth: 760 }}>
          <thead><tr><th>Code</th><th className="r">Each</th><th className="r">Used</th><th>Expires</th><th>Note</th><th>Created</th><th>State</th><th /></tr></thead>
          <tbody>{q.data.data.map((c) => (
            <tr key={c.id}>
              <td className="num">…{c.hint}</td><td className="r"><Money v={c.amount} /></td><td className="r num">{c.uses} / {c.max_uses}</td>
              <td className="muted">{c.expires_at ? when(c.expires_at) : "never"}</td><td className="muted">{c.note ?? "—"}</td><td className="muted">{ago(c.created_at)}</td>
              <td><StatusChip s={c.state} /></td>
              <td>{c.state === "active" && <button className="pill pill-sm pill-danger" onClick={act(() => post(`/api/admin/codes/${c.id}/disable`), "Code disabled.")}>Disable</button>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>
  );
}

export default function Admin() {
  const TABS: [string, string, React.ComponentType][] = [
    ["overview", "Overview", Overview], ["deposits", "Deposits", Deposits], ["inflows", "Inflows", Inflows], ["accounts", "Accounts", Accounts], ["codes", "Promo codes", Codes],
    ["models", "Models and flags", Models], ["dead", "Dead jobs", Dead], ["audit", "Audit log", Audit],
  ];
  return (
    <>
      <PageTitle title="Admin">Operator tools. Every action is checked against your admin role on the server and written to the audit log.</PageTitle>
      <Tabs.Root defaultValue="overview" className="grid gap-6">
        <Tabs.List className="flex flex-wrap gap-2" aria-label="Admin sections">{TABS.map(([v, l]) => <Tabs.Trigger key={v} value={v} className={tab}>{l}</Tabs.Trigger>)}</Tabs.List>
        {TABS.map(([v, , C]) => <Tabs.Content key={v} value={v}><Panel><C /></Panel></Tabs.Content>)}
      </Tabs.Root>
    </>
  );
}
