"use client";
// Check a receipt yourself, step by step, in the browser: fields → leaf → proof → root → the root anchored
// on-chain. Uses the same functions as @hollow/sdk's verifyReceipt and trusts nothing the API says.
import { useState } from "react";
import { createPublicClient, http, type Hex } from "viem";
import { receiptAnchorAbi, receiptLeaf, verifyProof } from "@hollow/chain";
import { get } from "@/lib/api/client";
import type { Activity, List, ReceiptProof } from "@/lib/api/types";
import { CHAINS, chainCfg, viemChains } from "@/lib/chains";

type Step = { name: string; state: "idle" | "ok" | "bad" | "skip"; note?: string };
const STEPS = ["Fields hash to the leaf", "Proof leads from the leaf to the root", "Root matches the one anchored on-chain"];

export async function checkReceipt(r: ReceiptProof, anchor?: { chainId: number; address: Hex } | null): Promise<Step[]> {
  const out: Step[] = STEPS.map((name) => ({ name, state: "idle" }));
  let leaf: Hex;
  try { leaf = receiptLeaf(r.fields as never); } catch (e) { out[0] = { ...out[0]!, state: "bad", note: `Fields don't parse: ${(e as Error).message}` }; return out; }
  out[0] = leaf.toLowerCase() === r.leaf.toLowerCase()
    ? { ...out[0]!, state: "ok", note: leaf }
    : { ...out[0]!, state: "bad", note: `Recomputed ${leaf}, receipt says ${r.leaf}` };
  if (out[0].state === "bad") return out;
  if (!r.proof || !r.root) { out[1] = { ...out[1]!, state: "skip", note: `Epoch ${r.epoch} is still ${r.epoch_status}; its tree is built when it closes.` }; out[2] = { ...out[2]!, state: "skip" }; return out; }
  out[1] = verifyProof(r.leaf, r.proof, r.root) ? { ...out[1]!, state: "ok", note: `${r.proof.length} sibling hashes → ${r.root}` } : { ...out[1]!, state: "bad", note: "The proof does not lead to that root." };
  if (out[1].state === "bad") return out;
  const chain = anchor ? viemChains.find((c) => c.id === anchor.chainId) : undefined;
  if (!anchor || !chain) { out[2] = { ...out[2]!, state: "skip", note: "No anchor contract configured on this deployment." }; return out; }
  try {
    const client = createPublicClient({ chain, transport: http(chainCfg(anchor.chainId)?.rpcs[0]) });
    const onchain = (await client.readContract({ address: anchor.address, abi: receiptAnchorAbi, functionName: "rootOf", args: [BigInt(r.epoch)] })) as Hex;
    out[2] = onchain.toLowerCase() === r.root.toLowerCase()
      ? { ...out[2]!, state: "ok", note: `rootOf(${r.epoch}) on chain ${anchor.chainId} = ${onchain}` }
      : { ...out[2]!, state: "bad", note: /^0x0+$/.test(onchain) ? `Epoch ${r.epoch} isn't anchored yet.` : `Chain has ${onchain}` };
  } catch (e) { out[2] = { ...out[2]!, state: "bad", note: `Couldn't read the chain: ${(e as Error).message.split("\n")[0]}` }; }
  return out;
}

export function Verifier({ compact }: { compact?: boolean }) {
  const [text, setText] = useState("");
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run(r: ReceiptProof) {
    setBusy(true); setErr(null);
    try {
      const ep = await get<{ anchor_contract: { chain_id: number; address: Hex } | null }>("/api/epochs?limit=1").catch(() => null);
      const anchor = ep?.anchor_contract ? { chainId: ep.anchor_contract.chain_id, address: ep.anchor_contract.address } : CHAINS.find((c) => c.contracts.anchor) ? { chainId: CHAINS.find((c) => c.contracts.anchor)!.id, address: CHAINS.find((c) => c.contracts.anchor)!.contracts.anchor! } : null;
      setSteps(await checkReceipt(r, anchor));
    } finally { setBusy(false); }
  }

  async function loadLatest() {
    setErr(null);
    try {
      const a = await get<List<Activity>>("/api/me/activity?limit=1");
      if (!a.data[0]) { setErr("No calls on this account yet. Make one in the playground first."); return; }
      const r = await get<ReceiptProof>(`/api/receipts/${a.data[0].id}`);
      setText(JSON.stringify(r, null, 2));
      await run(r);
    } catch (e) { setErr((e as { isAuth?: boolean }).isAuth ? "Sign in to load your own receipts, or paste one below." : (e as Error).message); }
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2">
        <button className="pill pill-primary" onClick={loadLatest} disabled={busy}>Verify my latest call</button>
        <button className="pill" disabled={busy || !text.trim()} onClick={() => { try { run(JSON.parse(text) as ReceiptProof); } catch { setErr("That isn't valid receipt JSON."); } }}>Verify pasted receipt</button>
      </div>
      <div className="field">
        <label htmlFor="rcpt">Receipt JSON from <code>GET /api/receipts/:callId</code></label>
        <textarea id="rcpt" className="textarea" rows={compact ? 5 : 8} value={text} onChange={(e) => setText(e.target.value)} placeholder='{ "call_id": "…", "fields": { … }, "leaf": "0x…", "proof": [ … ], "root": "0x…", "epoch": "…" }' spellCheck={false} />
      </div>
      {err && <p role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
      {steps && (
        <ol className="grid gap-0 m-0 p-0" style={{ listStyle: "none" }} aria-live="polite">
          {steps.map((s, i) => (
            <li key={s.name} className="grid gap-1 py-3 rule-t" style={{ gridTemplateColumns: "auto 1fr" }}>
              <span className="chip mr-3" data-tone={s.state === "ok" ? "ok" : s.state === "bad" ? "bad" : "warn"}>{s.state === "ok" ? "pass" : s.state === "bad" ? "fail" : s.state === "skip" ? "n/a" : "…"}</span>
              <span className="text-strong">{i + 1}. {s.name}</span>
              {s.note && <span className="muted col-start-2 break-all" style={{ fontSize: "var(--step-micro)" }}>{s.note}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
