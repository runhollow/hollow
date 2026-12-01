"use client";
// Withdrawals: the API debits the balance and signs an EIP-712 voucher; the user submits voucher.tx from any
// wallet before the deadline. An expired voucher is refunded automatically.
import { useEffect, useState } from "react";
import type { Hex } from "viem";
import { PageTitle } from "@/components/app/shell";
import { Empty, ErrorState, Hash, Money, Panel, Rows, StatusChip, ago } from "@/components/ui/bits";
import { toast, toastError } from "@/components/ui/toast";
import { explain } from "@/components/wallet";
import { post } from "@/lib/api/client";
import type { NewWithdrawal, Withdrawal } from "@/lib/api/types";
import { CHAINS, chainCfg, explorerTx } from "@/lib/chains";
import { formatMicro, microFrom, parseUsdToMicro } from "@/lib/money";
import { useBalance, useInvalidate, useMe, useWithdrawals } from "@/lib/queries";
import { STAGE_TEXT, useTx } from "@/lib/tx";

const FLOW = ["signing", "ready", "submitted", "completed"];

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const s = Math.max(0, Math.floor(until - now / 1000));
  return <span className="num" style={{ color: s < 600 ? "var(--warn)" : undefined }}>{s === 0 ? "expired" : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m ${s % 60}s left`}</span>;
}

function Row({ w }: { w: Withdrawal }) {
  const tx = useTx();
  const inv = useInvalidate();
  const busy = !["idle", "done", "error"].includes(tx.stage);
  const deadline = Number(w.voucher?.message?.deadline ?? 0);
  const step = FLOW.indexOf(w.status);
  async function submit() {
    if (!w.voucher) return;
    try { await tx.send(w.chain_id, w.voucher.tx.to, w.voucher.tx.data); toast("Withdrawal submitted.", "ok"); await inv("withdrawals", "balance"); }
    catch (x) { toastError(explain(x)); }
  }
  return (
    <tr>
      <td className="muted whitespace-nowrap">{ago(w.created_at)}</td>
      <td className="r text-strong"><Money v={w.amount} /></td>
      <td><Hash v={w.to} /><div className="muted" style={{ fontSize: "var(--step-micro)" }}>{chainCfg(w.chain_id)?.name ?? `chain ${w.chain_id}`}</div></td>
      <td>
        <div className="grid gap-1">
          <StatusChip s={w.status} />
          {step >= 0 && <ol className="flex gap-1 m-0 p-0" style={{ listStyle: "none" }} aria-label="Progress">{FLOW.map((f, i) => <li key={f} title={f} style={{ width: 18, height: 3, background: i <= step ? "var(--accent)" : "var(--bg-sunk)" }} />)}</ol>}
        </div>
      </td>
      <td>{w.status === "ready" && deadline > 0 ? <Countdown until={deadline} /> : w.tx_hash ? <Hash v={w.tx_hash} href={explorerTx(w.chain_id, w.tx_hash)} /> : <span className="muted">—</span>}</td>
      <td className="whitespace-nowrap">
        {w.status === "ready" && w.voucher && <button className="pill pill-sm pill-primary" disabled={busy} onClick={submit}>{busy ? STAGE_TEXT[tx.stage] || "Working…" : "Submit on chain"}</button>}
      </td>
    </tr>
  );
}

export default function Withdraw() {
  const me = useMe();
  const bal = useBalance();
  const q = useWithdrawals();
  const inv = useInvalidate();
  const [chainId, setChainId] = useState<number>(CHAINS[0]?.id ?? 0);
  const [token, setToken] = useState("");
  const [to, setTo] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const cfg = chainCfg(chainId);
  const wallets = me.data?.wallets ?? [];
  useEffect(() => { if (!to && wallets[0]) setTo(wallets[0].address); }, [wallets, to]);
  useEffect(() => { if (cfg && !cfg.stables.find((s) => s.symbol === token)) setToken(cfg.stables[0]?.symbol ?? ""); }, [cfg, token]);
  const micro = parseUsdToMicro(amount);
  const avail = microFrom(bal.data?.available);
  const err = amount === "" ? null : micro === null ? "Up to 6 decimals" : micro < 1_000_000n ? "Minimum $1" : micro > avail ? `More than your available ${formatMicro(avail)}` : null;

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (err || !micro) return;
    setBusy(true);
    try {
      const r = await post<NewWithdrawal>("/api/withdrawals", { amount_usd: amount, chain_id: chainId, token, to: to as Hex });
      toast(`Withdrawal of ${formatMicro(r.amount)} is being signed.`, "ok");
      setAmount("");
      await inv("withdrawals", "balance");
    } catch (x) { toastError(x); } finally { setBusy(false); }
  }

  return (
    <>
      <PageTitle title="Withdraw" aside={bal.data && <span className="chip">available <Money v={bal.data.available} /></span>}>
        Hollow signs a voucher for the amount; you submit it from any wallet and the gateway pays out. If you don&apos;t submit before the deadline, the amount comes back to your balance.
      </PageTitle>
      <Panel title="New withdrawal">
        {CHAINS.length === 0 ? <Empty title="No payout networks on this deployment">The operator hasn&apos;t configured a withdrawal gateway (NEXT_PUBLIC_CHAINS / CHAINS_JSON).</Empty> : (
          <form className="grid gap-4 max-w-2xl" onSubmit={create}>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="field"><span className="field-label">Amount, USD</span><input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.trim())} placeholder="10.00" aria-invalid={!!err} aria-describedby="wd-err" /><span id="wd-err" className={err ? "err" : "hint"}>{err ?? "Minimum $1"}</span></label>
              <label className="field"><span className="field-label">Network</span><select className="select" value={chainId} onChange={(e) => setChainId(Number(e.target.value))}>{CHAINS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label className="field"><span className="field-label">Paid in</span><select className="select" value={token} onChange={(e) => setToken(e.target.value)}>{cfg?.stables.map((s) => <option key={s.symbol} value={s.symbol}>{s.symbol}</option>)}</select></label>
            </div>
            <label className="field"><span className="field-label">To</span>
              <select className="select" value={to} onChange={(e) => setTo(e.target.value)}>{wallets.map((w) => <option key={w.address} value={w.address}>{w.address}</option>)}</select>
              <span className="hint">Payouts go only to wallets linked to this account. Link another in Settings.</span>
            </label>
            <button className="pill pill-primary justify-self-start" disabled={busy || !!err || !micro || !to}>{busy ? "Requesting…" : "Request withdrawal"}</button>
          </form>
        )}
      </Panel>
      <Panel title="Withdrawals" pad={false}>
        {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : q.data.data.length === 0 ? <Empty title="No withdrawals yet" /> : (
          <div className="overflow-x-auto"><table className="table" style={{ minWidth: 600 }}>
            <thead><tr><th>Requested</th><th className="r">Amount</th><th>To</th><th>Status</th><th>Deadline / tx</th><th /></tr></thead>
            <tbody>{q.data.data.map((w) => <Row key={w.id} w={w} />)}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
