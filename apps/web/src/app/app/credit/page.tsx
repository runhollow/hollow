"use client";
// Credit: one balance pays for every call. This page shows what it holds and where it came from, and has the two
// ways to add to it: stablecoins (the full flow lives on /app/deposit) and a promo code. Gated by the shell.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { Copy, Empty, ErrorState, Hash, Money, Panel, Rows, Stat } from "@/components/ui/bits";
import { toast, toastError } from "@/components/ui/toast";
import { post } from "@/lib/api/client";
import type { ApiMoney } from "@/lib/money";
import type { LedgerRow } from "@/lib/api/types";
import { formatMicro, microFrom } from "@/lib/money";
import { useBalance, useInvalidate, useLedger, useMe, useUsage } from "@/lib/queries";

const SOURCE: Record<string, string> = { deposit: "Deposit", promo: "Promo", reward: "Usage reward", deposit_reversal: "Reorg reversal" };
const DAY = 86_400_000;

function reference(r: LedgerRow) {
  const m = r.meta ?? {};
  if (r.kind === "promo") return m.code ? <>code <span className="num">{String(m.code)}</span></> : <>{String(m.reason ?? "granted by Hollow")}</>;
  if (r.kind === "reward") return <>epoch <span className="num">{String(m.epoch ?? "—")}</span></>;
  if (m.payer) return <>x402 from <Hash v={String(m.payer)} /></>;
  if (m.from) return <>from <Hash v={String(m.from)} /></>;
  if (m.by) return <>credited after review</>;
  return <span className="muted">—</span>;
}

function Redeem() {
  const inv = useInvalidate();
  const box = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  // ?redeem=1 (the R quick key from another page) or the hollow:redeem event (R pressed on this page) focuses the box.
  useEffect(() => {
    const focus = () => { box.current?.scrollIntoView({ behavior: "smooth", block: "center" }); box.current?.focus({ preventScroll: true }); };
    if (new URLSearchParams(window.location.search).has("redeem")) { focus(); history.replaceState(null, "", "/app/credit"); }
    window.addEventListener("hollow:redeem", focus);
    return () => window.removeEventListener("hollow:redeem", focus);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setDone(null);
    try {
      const r = await post<{ added: ApiMoney }>("/api/redeem", { code: code.trim() });
      setDone(`${formatMicro(r.added)} added to your balance.`);
      toast(`${formatMicro(r.added)} added.`, "ok");
      setCode("");
      await inv("balance", "ledger");
    } catch (x) { toastError(x); } finally { setBusy(false); }
  }

  return (
    <Panel title="Redeem a code" aside={<span className="muted" style={{ fontSize: "var(--step-micro)" }}>gift or promo</span>} className="lg:col-span-4">
      <form id="redeem" className="grid gap-3" onSubmit={submit} style={{ scrollMarginTop: 80 }}>
        <label className="field">
          <span className="field-label">Code</span>
          <input ref={box} className="input" style={{ fontFamily: "var(--font-mono)", letterSpacing: "0.04em" }} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="HOLLOW-XXXX-XXXX-XXXX" autoComplete="off" spellCheck={false} maxLength={64} />
          <span className="hint">Dashes and letter case don&apos;t matter. One redemption per account.</span>
        </label>
        <button className="pill pill-primary justify-self-start" disabled={busy || code.replace(/[^a-z0-9]/gi, "").length < 4}>{busy ? "Checking…" : "Redeem"}</button>
        {done && <p role="status" style={{ color: "var(--ok)", fontSize: "var(--step-small)" }}>{done}</p>}
      </form>
    </Panel>
  );
}

export default function CreditPage() {
  const me = useMe();
  const bal = useBalance();
  const ledger = useLedger();
  const usage = useUsage(30);
  const d = me.data?.deposit;

  const credits = useMemo(() => (ledger.data?.data ?? []).filter((r) => r.kind in SOURCE && r.bucket === "available"), [ledger.data]);
  const since = Date.now() - 30 * DAY;
  const recent = credits.filter((r) => new Date(r.at).getTime() > since);
  const added = recent.reduce((a, r) => a + microFrom(r.amount), 0n);
  const spent = (usage.data?.data ?? []).reduce((a, r) => a + microFrom(r.cost), 0n);
  const by = (k: string) => credits.filter((r) => r.kind === k).reduce((a, r) => a + microFrom(r.amount), 0n);
  const busy = bal.data ? microFrom(bal.data.held) + microFrom(bal.data.withdrawing) : 0n;
  const runway = spent > 0n && bal.data ? Number((microFrom(bal.data.available) * 30n) / spent) : null;

  return (
    <>
      <PageTitle title="Credit" aside={
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/app/withdraw" className="pill pill-sm">Withdraw</Link>
          <Link href="/app/deposit" className="pill pill-sm pill-primary">Add funds <span className="arrow">→</span></Link>
        </div>
      }>
        Every call is paid from one balance, held in USD to the micro-dollar. Top it up with stablecoins from any wallet, or redeem a code.
      </PageTitle>

      {bal.error ? <ErrorState error={bal.error} retry={() => bal.refetch()} /> : (
        <div className="panel grid sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Available" value={bal.data ? <Money v={bal.data.available} /> : "…"} sub={runway == null ? "ready for any model" : runway > 365 ? "more than a year at your current pace" : `about ${runway} day${runway === 1 ? "" : "s"} at your 30-day pace`} />
          <div className="sm:rule-l max-sm:rule-t"><Stat label="In use" value={bal.data ? <Money v={busy} /> : "…"} sub={bal.data ? <><Money v={bal.data.held} /> held by open calls · <Money v={bal.data.withdrawing} /> withdrawing</> : null} /></div>
          <div className="xl:rule-l max-xl:rule-t"><Stat label="Spent · 30 days" value={usage.data ? <Money v={spent} /> : "…"} sub={<Link href="/app/usage" className="underline underline-offset-4">by model and day</Link>} /></div>
          <div className="sm:rule-l max-xl:rule-t"><Stat label="Added · 30 days" tone={added > 0n ? "ok" : undefined} value={ledger.data ? <Money v={added} /> : "…"} sub={`${recent.length} credit${recent.length === 1 ? "" : "s"}${bal.data?.discount_bps ? ` · ${bal.data.discount_bps / 100}% staking discount on calls` : ""}`} /></div>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-12 items-start">
        <Panel title="Add funds" className="lg:col-span-8" aside={<Link href="/app/deposit" className="muted underline underline-offset-4" style={{ fontSize: "var(--step-micro)" }}>Full deposit page</Link>}>
          {!me.data ? <Rows n={3} /> : !d || (d.vaults.length === 0 && !d.address) ? (
            <Empty title="Deposits aren't set up on this deployment">The operator has set no vault contracts and no deposit key. A promo code still works.</Empty>
          ) : (
            <div className="grid gap-5 md:grid-cols-2">
              <div className="grid gap-3 content-start">
                <p className="label" style={{ color: "var(--fg-muted)" }}>From a wallet</p>
                {d.vaults.length ? (
                  <>
                    <ul className="m-0 p-0 grid gap-1" style={{ listStyle: "none", fontSize: "var(--step-small)" }}>
                      {d.vaults.map((v) => <li key={v.chain_id} className="flex justify-between gap-3"><span className="text-strong">{v.name}</span><span className="muted">{v.tokens.map((t) => t.symbol).join(", ")}</span></li>)}
                    </ul>
                    <p className="muted" style={{ fontSize: "var(--step-micro)" }}>Connect a wallet and approve once. The vault tags the deposit with a one-way hash of your account, never your address.</p>
                    <Link href="/app/deposit" className="pill pill-sm pill-primary justify-self-start">Deposit from a wallet <span className="arrow">→</span></Link>
                  </>
                ) : <p className="muted">No vault contract on this deployment.</p>}
              </div>
              <div className="grid gap-3 content-start md:rule-l md:pl-5 max-md:rule-t max-md:pt-5">
                <p className="label" style={{ color: "var(--fg-muted)" }}>To your own address</p>
                {d.address ? (
                  <>
                    <p className="break-all text-strong" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--step-small)" }}>{d.address}</p>
                    <Copy text={d.address} label="Copy address" />
                    <p className="muted" style={{ fontSize: "var(--step-micro)" }}>A plain stablecoin transfer, no wallet connection needed. Lands after the network&apos;s confirmations.</p>
                  </>
                ) : <p className="muted">No personal address on this deployment. Use a wallet deposit.</p>}
              </div>
            </div>
          )}
          <p className="muted mt-4" style={{ fontSize: "var(--step-micro)" }}>Stablecoins count one to one in dollars. Anything else sent to Hollow waits for a manual review.</p>
        </Panel>
        <Redeem />
      </div>

      <div className="grid gap-3 lg:grid-cols-12 items-start">
        <Panel title="Credit history" pad={false} className="lg:col-span-8" aside={<Link href="/app/ledger" className="muted underline underline-offset-4" style={{ fontSize: "var(--step-micro)" }}>Full ledger</Link>}>
          {ledger.error ? <ErrorState error={ledger.error} retry={() => ledger.refetch()} /> : !ledger.data ? <Rows n={4} /> : credits.length === 0 ? (
            <Empty title="Nothing added yet">Deposits, codes and usage rewards show here once they reach your balance.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="table" style={{ minWidth: 560 }}>
                <thead><tr><th>When</th><th>Source</th><th>Reference</th><th className="r">Amount</th></tr></thead>
                <tbody>{credits.slice(0, 25).map((r) => (
                  <tr key={r.id}>
                    <td className="muted whitespace-nowrap">{new Date(r.at).toLocaleString()}</td>
                    <td><span className="chip">{SOURCE[r.kind]}</span></td>
                    <td className="muted">{reference(r)}</td>
                    <td className="r num" style={{ color: microFrom(r.amount) < 0n ? "var(--bad)" : "var(--fg-strong)" }}><Money v={r.amount} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title="Where it came from" className="lg:col-span-4" aside={<span className="muted" style={{ fontSize: "var(--step-micro)" }}>last 200 ledger entries</span>}>
          {!ledger.data ? <Rows n={3} /> : (
            <dl className="grid m-0" style={{ fontSize: "var(--step-small)" }}>
              {(["deposit", "promo", "reward"] as const).map((k) => (
                <div key={k} className="flex justify-between gap-3 rule-b py-2"><dt className="muted">{SOURCE[k]}s</dt><dd className="m-0 num text-strong"><Money v={by(k)} /></dd></div>
              ))}
              <div className="flex justify-between gap-3 py-2"><dt className="muted">Staking discount</dt><dd className="m-0 num text-strong">{bal.data?.discount_bps ? `${bal.data.discount_bps / 100}%` : "none"}</dd></div>
            </dl>
          )}
          <p className="muted mt-3" style={{ fontSize: "var(--step-micro)" }}>Stake HOLLOW for a discount on every call, and earn usage rewards each epoch. <Link href="/app/rewards" className="underline underline-offset-4">Stake &amp; rewards</Link></p>
        </Panel>
      </div>
    </>
  );
}
