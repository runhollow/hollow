"use client";
// Two ways in: call DepositVault.deposit(token, amount, accountRef) from a wallet, or send stablecoins to the
// account's own HD deposit address. Credits land after the chain's confirmation depth.
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Tabs } from "radix-ui";
import { parseUnits, type Hex } from "viem";
import { useConnection } from "wagmi";
import { depositVaultAbi } from "@hollow/chain/abi";
import { PageTitle } from "@/components/app/shell";
import { Copy, Empty, Hash, Money, Panel, Rows, StatusChip, when } from "@/components/ui/bits";
import { toast, toastError } from "@/components/ui/toast";
import { ConnectWalletButton, explain } from "@/components/wallet";
import { explorerTx } from "@/lib/chains";
import { useBalance, useInvalidate, useLedger, useMe } from "@/lib/queries";
import { STAGE_TEXT, useTx } from "@/lib/tx";

function Qr({ text }: { text: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => { QRCode.toString(text, { type: "svg", margin: 1, color: { dark: "#111111", light: "#00000000" } }).then(setSvg, () => setSvg("")); }, [text]);
  return <div className="w-44 h-44 p-2" style={{ background: "var(--bg-sunk)" }} role="img" aria-label="QR code of the deposit address" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function VaultDeposit({ vaults, accountRef }: { vaults: NonNullable<ReturnType<typeof useMe>["data"]>["deposit"]["vaults"]; accountRef: Hex }) {
  const { address, isConnected } = useConnection();
  const inv = useInvalidate();
  const tx = useTx();
  const [ci, setCi] = useState(0);
  const [ti, setTi] = useState(0);
  const [amount, setAmount] = useState("");
  // After a deposit, refetch until the indexer credits it (it waits for the chain's confirmations).
  const [watching, setWatching] = useState(false);
  const bal = useBalance();
  const [startBal, setStartBal] = useState<string | null>(null);
  useEffect(() => {
    if (!watching) return;
    const t0 = Date.now();
    const id = setInterval(() => { void inv("balance", "ledger"); if (Date.now() - t0 > 180_000) setWatching(false); }, 3000);
    return () => clearInterval(id);
  }, [watching]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (watching && startBal != null && bal.data && bal.data.available.micro !== startBal) { setWatching(false); toast("Deposit credited.", "ok"); }
  }, [bal.data, watching, startBal]);
  const v = vaults[ci]!;
  const t = v.tokens[ti] ?? v.tokens[0];
  const ok = /^\d+(\.\d{1,6})?$/.test(amount) && Number(amount) > 0;
  const busy = !["idle", "done", "error"].includes(tx.stage);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (!address || !t || !ok) return;
    try {
      const raw = parseUnits(amount, t.decimals);
      await tx.ensureAllowance(v.chain_id, t.address, address, v.vault, raw);
      await tx.write(v.chain_id, v.vault, depositVaultAbi, "deposit", [t.address, raw, accountRef]);
      setStartBal(bal.data?.available.micro ?? null);
      setAmount("");
      setWatching(true);
    } catch (x) { toastError(explain(x)); }
  }

  return (
    <form className="grid gap-4 max-w-xl" onSubmit={go}>
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="field"><span className="field-label">Network</span><select className="select" value={ci} onChange={(e) => { setCi(Number(e.target.value)); setTi(0); }}>{vaults.map((x, i) => <option key={x.chain_id} value={i}>{x.name}</option>)}</select></label>
        <label className="field"><span className="field-label">Token</span><select className="select" value={ti} onChange={(e) => setTi(Number(e.target.value))}>{v.tokens.map((x, i) => <option key={x.address} value={i}>{x.symbol}</option>)}</select></label>
      </div>
      <label className="field"><span className="field-label">Amount</span><input className="input num" inputMode="decimal" placeholder="25.00" value={amount} onChange={(e) => setAmount(e.target.value.trim())} aria-invalid={amount !== "" && !ok} /><span className="hint">Stablecoins are credited 1:1 in USD.</span></label>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 m-0" style={{ fontSize: "var(--step-micro)" }}>
        <dt className="muted">Vault</dt><dd className="m-0"><Hash v={v.vault} /></dd>
        <dt className="muted">Your account tag</dt><dd className="m-0"><Hash v={accountRef} /> <span className="muted">· a one-way hash, not your address</span></dd>
      </dl>
      {!isConnected ? <div className="flex items-center gap-3 flex-wrap"><ConnectWalletButton className="pill pill-primary" /><span className="muted">Use the wallet that holds the tokens.</span></div> : (
        <div className="flex items-center gap-3 flex-wrap">
          <button className="pill pill-primary" disabled={!ok || busy}>{busy ? "Working…" : "Approve and deposit"}</button>
          {tx.stage !== "idle" && <span className="muted" aria-live="polite">{tx.stage === "done" && watching ? "On chain. Waiting for confirmations before it's credited…" : STAGE_TEXT[tx.stage]}</span>}
          {tx.hash && <Hash v={tx.hash} href={explorerTx(v.chain_id, tx.hash)} />}
        </div>
      )}
    </form>
  );
}

export default function Deposit() {
  const me = useMe();
  const bal = useBalance();
  const ledger = useLedger();
  const d = me.data?.deposit;
  const credits = (ledger.data?.data ?? []).filter((r) => r.kind.startsWith("deposit")).slice(0, 12);
  return (
    <>
      <PageTitle title="Deposit" aside={bal.data && <span className="chip">available <Money v={bal.data.available} /></span>}>
        Add funds in stablecoins. Your balance is held in USD, to the micro-dollar. Nothing on chain links a deposit to your prompts.
      </PageTitle>
      <Panel>
        {!me.data ? <Rows n={4} /> : !d || (d.vaults.length === 0 && !d.address) ? (
          <Empty title="Deposits aren't configured on this deployment">The operator has set no vault contracts (CHAINS_JSON) and no deposit key (DEPOSIT_XPUB). An admin can still credit you a promo balance.</Empty>
        ) : (
          <Tabs.Root defaultValue={d.vaults.length ? "vault" : "address"} className="grid gap-6">
            <Tabs.List className="flex gap-2" aria-label="Deposit method">
              {d.vaults.length > 0 && <Tabs.Trigger value="vault" className="pill pill-sm data-[state=active]:bg-[var(--accent)] data-[state=active]:text-[var(--accent-ink)]">From a wallet</Tabs.Trigger>}
              <Tabs.Trigger value="address" className="pill pill-sm data-[state=active]:bg-[var(--accent)] data-[state=active]:text-[var(--accent-ink)]">To your address</Tabs.Trigger>
            </Tabs.List>
            {d.vaults.length > 0 && <Tabs.Content value="vault"><VaultDeposit vaults={d.vaults} accountRef={d.account_ref} /></Tabs.Content>}
            <Tabs.Content value="address">
              {d.address ? (
                <div className="grid sm:grid-cols-[auto_1fr] gap-6 items-start">
                  <Qr text={d.address} />
                  <div className="grid gap-3">
                    <p className="label" style={{ color: "var(--fg-muted)" }}>Your deposit address</p>
                    <p className="break-all text-strong" style={{ fontFamily: "var(--font-mono)", fontSize: "var(--step-lead)" }}>{d.address}</p>
                    <Copy text={d.address} label="Copy address" />
                    <p className="muted">Send supported stablecoins on a supported network. Use this address only for this account; anything else sent here goes to review.</p>
                  </div>
                </div>
              ) : <Empty title="No personal address on this deployment">The operator hasn't set DEPOSIT_XPUB. Use a wallet deposit instead.</Empty>}
            </Tabs.Content>
          </Tabs.Root>
        )}
      </Panel>
      <Panel title="Recent credits" pad={false}>
        {!ledger.data ? <Rows n={3} /> : credits.length === 0 ? <Empty title="No deposits yet">Credits show here once confirmed.</Empty> : (
          <table className="table"><thead><tr><th>When</th><th>Kind</th><th>Reference</th><th className="r">Amount</th></tr></thead>
            <tbody>{credits.map((r) => <tr key={r.id}><td className="muted">{when(r.at)}</td><td><StatusChip s={r.kind} /></td><td className="muted break-all">{String(r.meta?.tx ?? r.meta?.reason ?? "—")}</td><td className="r"><Money v={r.amount} /></td></tr>)}</tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
