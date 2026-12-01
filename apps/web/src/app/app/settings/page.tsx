"use client";
// Settings: the account (name, ids), the wallets that sign in to it, its sessions, what this browser remembers,
// and a full export of what Hollow keeps. There is no email or password: a linked wallet is the login.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Hex } from "viem";
import { useConnection, useSignMessage } from "wagmi";
import { PageTitle } from "@/components/app/shell";
import { Copy, Empty, ErrorState, Hash, Panel, Rows, ago, when } from "@/components/ui/bits";
import { Dialog } from "@/components/ui/dialog";
import { toast, toastError } from "@/components/ui/toast";
import { ConnectWalletButton, explain } from "@/components/wallet";
import { del, get, patch, post } from "@/lib/api/client";
import { linkWallet } from "@/lib/siwe";
import { useInvalidate, useMe, useModels, useSessions } from "@/lib/queries";

const row = "grid grid-cols-[150px_minmax(0,1fr)] max-sm:grid-cols-1 gap-x-4 gap-y-1 rule-b py-3";
const small = { fontSize: "var(--step-micro)" } as const;

function Profile() {
  const me = useMe();
  const inv = useInvalidate();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (me.data) setName(me.data.name ?? ""); }, [me.data?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  if (me.error) return <ErrorState error={me.error} retry={() => me.refetch()} />;
  if (!me.data) return <Rows n={4} />;
  const m = me.data;
  const dirty = name.trim() !== (m.name ?? "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await patch("/api/me", { name: name.trim() || null }); toast("Name saved.", "ok"); await inv("me"); }
    catch (x) { toastError(x); } finally { setBusy(false); }
  }

  return (
    <div className="grid">
      <form className={row} onSubmit={save} style={{ paddingTop: 0 }}>
        <label htmlFor="acct-name" className="muted self-center">Name</label>
        <div className="flex flex-wrap gap-2 items-center">
          <input id="acct-name" className="input" style={{ maxWidth: 320 }} maxLength={60} placeholder="Unnamed" value={name} onChange={(e) => setName(e.target.value)} disabled={!!m.acting_as} />
          <button className="pill pill-sm pill-primary" disabled={!dirty || busy || !!m.acting_as}>{busy ? "Saving…" : "Save"}</button>
          <span className="muted" style={small}>{m.acting_as ? "Switch back to your own account to rename it." : "Only you and orgs you join see it."}</span>
        </div>
      </form>
      <div className={row}><span className="muted">Account ID</span><span className="flex flex-wrap items-center gap-2"><code className="break-all">{m.id}</code><Copy text={m.id} /></span></div>
      <div className={row}><span className="muted">Deposit tag</span><span><Hash v={m.deposit.account_ref} /> <span className="muted" style={small}>· one-way hash the vault records instead of your address</span></span></div>
      <div className={row}><span className="muted">Status</span><span>{m.frozen ? <span style={{ color: "var(--bad)" }}>Frozen. Calls and withdrawals are paused; contact the operator.</span> : <span style={{ color: "var(--ok)" }}>Active</span>}</span></div>
      {m.created_at && <div className={row}><span className="muted">Created</span><span>{when(m.created_at)}</span></div>}
      <div className={row} style={{ borderBottom: 0 }}><span className="muted">Organizations</span><span>{m.orgs.length ? m.orgs.map((o) => o.name).join(", ") : "None"} · <Link href="/app/orgs" className="underline underline-offset-4">Manage</Link>{m.admin_role && <> · admin role <b className="text-strong">{m.admin_role}</b></>}</span></div>
    </div>
  );
}

function Wallets() {
  const me = useMe();
  const inv = useInvalidate();
  const { address, chainId, isConnected } = useConnection();
  const { mutateAsync: signMessage } = useSignMessage();
  const [unlinking, setUnlinking] = useState<Hex | null>(null);
  const [busy, setBusy] = useState(false);
  const wallets = me.data?.wallets ?? [];
  const linked = !!address && wallets.some((w) => w.address.toLowerCase() === address.toLowerCase());

  async function link() {
    if (!address) return;
    setBusy(true);
    try { await linkWallet(address, chainId, (message) => signMessage({ message })); toast("Wallet linked.", "ok"); await inv("me"); }
    catch (x) { toastError(explain(x)); } finally { setBusy(false); }
  }

  return (
    <Panel title="Linked wallets" pad={false} aside={<span className="muted" style={small}>any of them can sign in</span>}>
      {!me.data ? <Rows n={2} /> : (
        <div className="overflow-x-auto">
          <table className="table" style={{ minWidth: 560 }}><thead><tr><th>Address</th><th>Kind</th><th>Linked</th><th /></tr></thead>
            <tbody>{wallets.map((w) => (
              <tr key={w.address}>
                <td><span className="inline-flex items-center gap-2"><Hash v={w.address} a={10} b={8} /><Copy text={w.address} />{address && w.address.toLowerCase() === address.toLowerCase() && <span className="chip">connected</span>}</span></td>
                <td>{w.kind === "eoa" ? "Wallet" : w.kind === "1271" ? "Smart account" : "Smart account (undeployed)"}</td>
                <td className="muted">{ago(w.verified_at)}</td>
                <td className="r">{wallets.length > 1 ? <button className="pill pill-sm pill-danger" onClick={() => setUnlinking(w.address)}>Unlink</button> : <span className="muted" style={small} title="An account needs at least one wallet">only wallet</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="rule-t p-4 flex flex-wrap items-center gap-3">
        {!isConnected ? <><ConnectWalletButton className="pill pill-sm" label="Connect a wallet to link" /><span className="muted" style={small}>then sign a message to prove you hold it. No transaction.</span></>
          : linked ? <span className="muted" style={small}>The connected wallet is already linked. Switch accounts in your wallet to link another.</span>
          : <><button className="pill pill-sm pill-primary" disabled={busy} onClick={link}>{busy ? "Sign in your wallet…" : "Link connected wallet"}</button><span className="muted" style={small}>Signs a message with <Hash v={address!} />. No transaction.</span></>}
      </div>
      {unlinking && (
        <Dialog open onOpenChange={(o) => !o && setUnlinking(null)} title="Unlink this wallet?" description={<>It can no longer sign in, receive withdrawals or earn rewards for this account.</>}>
          <div className="flex gap-2"><button className="pill pill-danger" onClick={async () => { try { await del(`/api/auth/wallets/${unlinking}`); toast("Wallet unlinked.", "ok"); setUnlinking(null); await inv("me"); } catch (x) { toastError(x); } }}>Unlink</button><button className="pill" onClick={() => setUnlinking(null)}>Cancel</button></div>
        </Dialog>
      )}
    </Panel>
  );
}

function Sessions() {
  const q = useSessions();
  const inv = useInvalidate();
  const router = useRouter();
  const [confirmAll, setConfirmAll] = useState(false);
  async function end(id: string) {
    try {
      const r = await del<{ current: boolean }>(`/api/auth/sessions/${id}`);
      if (r.current) { router.replace("/signin"); return; }
      toast("Session ended.", "ok"); await inv("sessions");
    } catch (x) { toastError(x); }
  }
  const n = q.data?.data.length ?? 0;
  return (
    <Panel title="Sessions" pad={false} className="lg:col-span-7" aside={<span className="muted num" style={small}>{q.data ? `${n} active` : ""}</span>}>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : n === 0 ? <Empty title="No active sessions">Odd, since you are signed in. Refresh the page.</Empty> : (
        <div className="overflow-x-auto">
          <table className="table" style={{ minWidth: 480 }}><thead><tr><th>Signed in</th><th>Expires</th><th /><th /></tr></thead>
            <tbody>{q.data.data.map((s) => (
              <tr key={s.id}>
                <td>{when(s.created_at)} <span className="muted" style={small}>· {ago(s.created_at)}</span></td>
                <td className="muted">{when(s.expires_at)}</td>
                <td>{s.current && <span className="chip" style={{ color: "var(--accent-text)", borderColor: "var(--accent)" }}>this browser</span>}</td>
                <td className="r"><button className="pill pill-sm" onClick={() => end(s.id)}>{s.current ? "Sign out" : "End"}</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="rule-t p-4 flex flex-wrap items-center gap-3">
        <button className="pill pill-sm pill-danger" onClick={() => setConfirmAll(true)}>Sign out everywhere</button>
        <span className="muted" style={small}>Hollow stores no IP or device for a session, so they are told apart only by when they started. API keys keep working.</span>
      </div>
      {confirmAll && (
        <Dialog open onOpenChange={(o) => !o && setConfirmAll(false)} title="Sign out everywhere?" description="Every session of this account ends, this one too. You sign in again with any linked wallet.">
          <div className="flex gap-2"><button className="pill pill-danger" onClick={async () => { try { await post("/api/auth/logout-all"); router.replace("/signin"); } catch (x) { toastError(x); } }}>Sign out everywhere</button><button className="pill" onClick={() => setConfirmAll(false)}>Cancel</button></div>
        </Dialog>
      )}
    </Panel>
  );
}

// Everything this browser keeps for Hollow. None of it is sent anywhere.
const LOCAL: [string, string][] = [["hollow.chat.model", "Chat model"], ["hollow.models.view", "Models page view"], ["hollow.rail", "Side menu"], ["hollow.media.jobs", "Media studio history"], ["hollow.actingAs", "Acting as an org"]];

function Browser() {
  const models = useModels();
  const [, tick] = useState(0);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const read = (k: string) => (mounted ? localStorage.getItem(k) : null);
  const set = (k: string, v: string | null, ev?: string) => { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); if (ev) window.dispatchEvent(new Event(ev)); tick((x) => x + 1); };
  const chat = (models.data?.data ?? []).filter((m) => m.hollow.kind === "chat" && m.hollow.available);
  const stored = LOCAL.filter(([k]) => read(k) != null);

  return (
    <Panel title="This browser" className="lg:col-span-5" aside={<span className="muted" style={small}>stored here only</span>}>
      <div className="grid gap-4">
        <label className="field"><span className="field-label">Default chat model</span>
          <select className="select" value={read("hollow.chat.model") ?? ""} onChange={(e) => set("hollow.chat.model", e.target.value || null)}>
            <option value="">Let Hollow pick</option>{chat.map((m) => <option key={m.id} value={m.id}>{m.hollow.name}{m.hollow.free_trial ? " · free" : ""}</option>)}
          </select>
          <span className="hint">Used by Chat. The playground keeps its own pick.</span>
        </label>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="field"><span className="field-label">Side menu</span>
            <div className="flex gap-1" role="group" aria-label="Side menu">
              {(["open", "folded"] as const).map((v) => <button key={v} type="button" className={`pill pill-sm ${(read("hollow.rail") ?? "open") === v ? "" : "pill-ghost"}`} aria-pressed={(read("hollow.rail") ?? "open") === v} onClick={() => set("hollow.rail", v, "hollow:rail")} style={{ textTransform: "capitalize" }}>{v}</button>)}
            </div>
          </div>
          <div className="field"><span className="field-label">Models page</span>
            <div className="flex gap-1" role="group" aria-label="Models page view">
              {(["cards", "list"] as const).map((v) => <button key={v} type="button" className={`pill pill-sm ${(read("hollow.models.view") ?? "cards") === v ? "" : "pill-ghost"}`} aria-pressed={(read("hollow.models.view") ?? "cards") === v} onClick={() => set("hollow.models.view", v)} style={{ textTransform: "capitalize" }}>{v}</button>)}
            </div>
          </div>
        </div>
        <div className="rule-t pt-4 grid gap-2">
          <p className="muted" style={small}>{stored.length ? <>Kept here: {stored.map(([, l]) => l).join(", ")}.</> : "Nothing is kept in this browser yet."} Chats are not saved anywhere.</p>
          <button type="button" className="pill pill-sm justify-self-start" disabled={!stored.length} onClick={() => { LOCAL.forEach(([k]) => localStorage.removeItem(k)); window.dispatchEvent(new Event("hollow:rail")); tick((x) => x + 1); toast("This browser's Hollow data is cleared.", "ok"); }}>Clear this browser</button>
        </div>
      </div>
    </Panel>
  );
}

function Data() {
  const [busy, setBusy] = useState(false);
  async function exportAll() {
    setBusy(true);
    try {
      const [account, balance, ledger, usage, activity, keys, sessions, webhooks] = await Promise.all([
        get("/api/me"), get("/api/me/balance"), get("/api/me/ledger?limit=200"), get("/api/me/usage?days=365"), get("/api/me/activity?limit=200"),
        get("/api/keys"), get("/api/auth/sessions"), get<{ job_webhook_secret?: string }>("/api/webhooks").then(({ job_webhook_secret: _secret, ...rest }) => rest).catch(() => null),
      ]);
      const out = { exported_at: new Date().toISOString(), note: "Everything Hollow keeps for this account. API key secrets exist only as a hash, and signing secrets are left out of this file on purpose.", account, balance, ledger, usage, activity, keys, sessions, webhooks };
      const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
      Object.assign(document.createElement("a"), { href: url, download: `hollow-account-${new Date().toISOString().slice(0, 10)}.json` }).click();
      URL.revokeObjectURL(url);
    } catch (x) { toastError(x); } finally { setBusy(false); }
  }
  const kept: [string, string][] = [
    ["Wallets", "the addresses that sign in, and when each was linked"],
    ["Money", "your balance and every ledger entry: deposits, holds, charges, codes, rewards, withdrawals"],
    ["Calls", "one billing row each: model, tokens, price, host, receipt. Never the prompt or the reply"],
    ["Keys and webhooks", "names, limits and URLs. Key secrets only as a hash; webhook secrets so deliveries can be signed"],
    ["Sessions", "start and expiry times. No IP address, no device, no user agent"],
  ];
  return (
    <Panel title="Your data" aside={<span className="muted" style={small}>what Hollow keeps, all of it</span>}>
      <ul className="m-0 p-0 grid gap-2" style={{ listStyle: "none", fontSize: "var(--step-small)" }}>
        {kept.map(([k, v]) => <li key={k} className="grid grid-cols-[150px_minmax(0,1fr)] max-sm:grid-cols-1 gap-x-4"><b className="text-strong" style={{ fontWeight: 500 }}>{k}</b><span className="muted">{v}</span></li>)}
      </ul>
      <div className="rule-t mt-4 pt-4 flex flex-wrap items-center gap-3">
        <button className="pill pill-sm pill-primary" onClick={exportAll} disabled={busy}>{busy ? "Collecting…" : "Export everything (JSON)"}</button>
        <span className="muted" style={small}>Built in this browser from the same endpoints the console reads. Last 200 ledger entries and calls, 365 days of usage.</span>
      </div>
    </Panel>
  );
}

export default function Settings() {
  return (
    <>
      <PageTitle title="Settings">Your account is the set of wallets linked to it. There is no email and no password: any linked wallet signs in.</PageTitle>
      <Panel title="Account"><Profile /></Panel>
      <Wallets />
      <div className="grid gap-3 lg:grid-cols-12 items-start">
        <Sessions />
        <Browser />
      </div>
      <Data />
    </>
  );
}
