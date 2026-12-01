"use client";
// Staking (discount tiers) and per-epoch usage rewards. Reads come straight from the contracts; claims use
// the calldata the API prepares from the posted Merkle root.
import { useEffect, useState } from "react";
import { erc20Abi, formatUnits, parseUnits, type Hex } from "viem";
import { useConnection, useReadContracts } from "wagmi";
import { stakingTiersAbi } from "@hollow/chain/abi";
import { PageTitle } from "@/components/app/shell";
import { Empty, ErrorState, Hash, Money, Panel, Rows, Stat, StatusChip } from "@/components/ui/bits";
import { toast, toastError } from "@/components/ui/toast";
import { ConnectWalletButton, explain } from "@/components/wallet";
import type { Reward } from "@/lib/api/types";
import { CHAINS, explorerTx } from "@/lib/chains";
import { useBalance, useInvalidate, useRewards } from "@/lib/queries";
import { STAGE_TEXT, useTx } from "@/lib/tx";

const chain = CHAINS.find((c) => c.contracts.staking && c.token);

function Staking() {
  const { address, isConnected } = useConnection();
  const tx = useTx();
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState<"stake" | "unstake">("stake");
  const staking = chain?.contracts.staking as Hex;
  const tok = chain?.token;
  const base = { chainId: chain?.id as never, address: staking, abi: stakingTiersAbi } as const;
  const r = useReadContracts({
    contracts: address ? [
      { ...base, functionName: "stakedOf", args: [address] },
      { ...base, functionName: "tierOf", args: [address] },
      { ...base, functionName: "discountBpsOf", args: [address] },
      { ...base, functionName: "pendingUnstake", args: [address] },
      { ...base, functionName: "getTiers" },
      { ...base, functionName: "cooldown" },
      { chainId: chain?.id as never, address: chain?.token?.address as Hex, abi: erc20Abi, functionName: "balanceOf", args: [address] },
    ] : [],
    query: { enabled: !!address && !!chain },
  });
  if (!chain || !tok) return <Empty title="Staking isn't deployed here">This deployment lists no staking contract or HOLLOW token in NEXT_PUBLIC_CHAINS.</Empty>;
  if (!isConnected) return <div className="flex items-center gap-3 flex-wrap"><ConnectWalletButton className="pill pill-primary" /><span className="muted">to see its stake and tier.</span></div>;
  if (r.error) return <ErrorState error={r.error} retry={() => r.refetch()} />;
  if (!r.data) return <Rows n={3} />;
  const [staked, tier, bps, pending, tiers, cooldown, wallet] = r.data.map((x) => x.result) as [bigint, number, number, readonly [bigint, bigint], readonly [readonly bigint[], readonly number[]], bigint, bigint];
  const fmt = (v: bigint) => `${Number(formatUnits(v ?? 0n, tok.decimals)).toLocaleString()} ${tok.symbol}`;
  const unlock = pending ? Number(pending[1]) : 0;
  const canWithdraw = pending && pending[0] > 0n && unlock * 1000 <= Date.now();
  const busy = !["idle", "done", "error"].includes(tx.stage);
  const max = (mode === "stake" ? wallet : staked) ?? 0n;
  const raw = /^\d+(\.\d{1,18})?$/.test(amount) ? parseUnits(amount, tok.decimals) : null;
  const tooMuch = raw != null && raw > max;
  const ok = raw != null && raw > 0n && !tooMuch;

  async function act(e: React.FormEvent) {
    e.preventDefault();
    if (!address || !ok) return;
    try {
      if (raw == null) return;
      if (mode === "stake") await tx.ensureAllowance(chain!.id, tok!.address, address, staking, raw);
      await tx.write(chain!.id, staking, stakingTiersAbi, mode === "stake" ? "stake" : "requestUnstake", [raw]);
      toast(mode === "stake" ? "Staked." : `Unstake requested. Withdraw after the ${Number(cooldown) / 86400}-day cooldown.`, "ok");
      setAmount(""); await r.refetch();
    } catch (x) { toastError(explain(x)); }
  }
  async function withdraw() {
    try { await tx.write(chain!.id, staking, stakingTiersAbi, "withdraw", []); toast("Unstaked tokens withdrawn.", "ok"); await r.refetch(); } catch (x) { toastError(explain(x)); }
  }

  return (
    <div className="grid gap-6">
      <div className="grid sm:grid-cols-3 gap-px" style={{ background: "var(--line)" }}>
        <Stat label="Staked" value={fmt(staked)} />
        <Stat label="Tier" value={`${tier}`} sub={`${(bps / 100).toFixed(2)}% off usage`} tone={bps > 0 ? "ok" : undefined} />
        <Stat label="Pending unstake" value={fmt(pending?.[0] ?? 0n)} sub={pending?.[0] ? (canWithdraw ? "ready to withdraw" : `unlocks ${new Date(unlock * 1000).toLocaleString()}`) : `cooldown ${Number(cooldown) / 86400} days`} />
      </div>
      {tiers && tiers[0].length > 0 && (
        <table className="table"><thead><tr><th>Tier</th><th className="r">Stake at least</th><th className="r">Discount</th></tr></thead>
          <tbody>{tiers[0].map((t, i) => <tr key={i} aria-current={tier === i + 1 ? "true" : undefined} style={tier === i + 1 ? { background: "var(--accent-wash)" } : undefined}><td>{i + 1}{tier === i + 1 && <span className="muted"> · you</span>}</td><td className="r num">{fmt(t)}</td><td className="r num">{(tiers[1][i]! / 100).toFixed(2)}%</td></tr>)}</tbody>
        </table>
      )}
      <form className="grid gap-3 max-w-lg" onSubmit={act}>
        <div className="flex gap-2" role="radiogroup" aria-label="Action">{(["stake", "unstake"] as const).map((m) => <button type="button" key={m} role="radio" aria-checked={mode === m} className={`pill pill-sm ${mode === m ? "pill-primary" : ""}`} onClick={() => { setMode(m); tx.reset(); }}>{m === "stake" ? "Stake" : "Unstake"}</button>)}</div>
        <label className="field"><span className="field-label">Amount, {tok.symbol}</span><input className="input num" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value.trim()); if (tx.stage === "done" || tx.stage === "error") tx.reset(); }} aria-invalid={tooMuch || undefined} />
          <span className="hint" style={tooMuch ? { color: "var(--bad)" } : undefined}>
            {tooMuch ? `More than you have. ` : ""}{mode === "stake" ? "In your wallet" : "Staked"}: {fmt(max)} · <button type="button" className="underline" onClick={() => setAmount(formatUnits(max, tok.decimals))}>Max</button>
          </span></label>
        <div className="flex gap-2 items-center flex-wrap">
          <button className="pill pill-primary" disabled={!ok || busy}>{mode === "stake" ? "Approve and stake" : "Request unstake"}</button>
          {canWithdraw && <button type="button" className="pill" disabled={busy} onClick={withdraw}>Withdraw unstaked</button>}
          {tx.stage !== "idle" && <span className="muted" aria-live="polite">{STAGE_TEXT[tx.stage]}</span>}
          {tx.hash && <Hash v={tx.hash} href={explorerTx(chain.id, tx.hash)} />}
        </div>
      </form>
    </div>
  );
}

function Claim({ r }: { r: Reward }) {
  const tx = useTx();
  const inv = useInvalidate();
  const busy = !["idle", "done", "error"].includes(tx.stage);
  // The claim is final once its transaction confirms; the credit follows when the indexer sees it.
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (!sent || r.claimed) return;
    const id = setInterval(() => void inv("rewards", "balance", "ledger"), 3000);
    const stop = setTimeout(() => clearInterval(id), 180_000);
    return () => { clearInterval(id); clearTimeout(stop); };
  }, [sent, r.claimed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (sent && !r.claimed) return <span className="muted" aria-live="polite">Claimed on chain. Crediting…</span>;
  return r.claimed ? <StatusChip s="claimed" /> : !r.posted || !r.claim_tx ? <span className="muted">root not posted yet</span> : (
    <button className="pill pill-sm pill-primary" disabled={busy} onClick={async () => {
      try { await tx.send(r.claim_tx!.chain_id, r.claim_tx!.to, r.claim_tx!.data); setSent(true); toast("Reward claimed.", "ok"); } catch (x) { toastError(explain(x)); }
    }}>{busy ? STAGE_TEXT[tx.stage] || "Working…" : "Claim"}</button>
  );
}

export default function Rewards() {
  const q = useRewards();
  const bal = useBalance();
  return (
    <>
      <PageTitle title="Stake and rewards">Stake HOLLOW for a usage discount, applied to every call at settle time. Each epoch, a share of fees goes to wallets in proportion to their time-weighted average stake (TWAB), so staking just before a snapshot earns almost nothing.</PageTitle>
      <Panel title="Your stake" aside={bal.data && bal.data.discount_bps > 0 ? <span className="chip" data-tone="ok">{(bal.data.discount_bps / 100).toFixed(2)}% applied to this account</span> : undefined}><Staking /></Panel>
      <Panel title="Epoch rewards" pad={false}>
        {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={3} /> : q.data.data.length === 0 ? <Empty title="No rewards yet">Rewards appear per epoch for your linked wallets once the epoch's reward root is built.</Empty> : (
          <div className="overflow-x-auto"><table className="table" style={{ minWidth: 640 }}>
            <thead><tr><th>Epoch</th><th>Wallet</th><th className="r">Amount</th><th>Root</th><th /></tr></thead>
            <tbody>{q.data.data.map((r) => <tr key={`${r.epoch}-${r.address}`}><td className="num">{r.epoch}</td><td><Hash v={r.address} /></td><td className="r text-strong"><Money v={r.amount} /></td><td><Hash v={r.root} /></td><td className="r"><Claim r={r} /></td></tr>)}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
