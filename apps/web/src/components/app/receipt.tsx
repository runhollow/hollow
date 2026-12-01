"use client";
// The receipt for one call, with an in-browser check of its Merkle proof and on-chain anchor.
import { useEffect, useState } from "react";
import { Copy, ErrorState, Hash, Rows, StatusChip } from "@/components/ui/bits";
import { Dialog } from "@/components/ui/dialog";
import { checkReceipt } from "@/components/verify";
import { get } from "@/lib/api/client";
import type { Epochs, ReceiptProof } from "@/lib/api/types";

type Step = Awaited<ReturnType<typeof checkReceipt>>[number];

export function ReceiptDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [r, setR] = useState<ReceiptProof | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  useEffect(() => { setR(null); setSteps(null); get<ReceiptProof>(`/api/receipts/${id}`).then(setR, setErr); }, [id]);
  async function verify() {
    if (!r) return;
    const ep = await get<Epochs>("/api/epochs?limit=1").catch(() => null);
    setSteps(await checkReceipt(r, ep?.anchor_contract ? { chainId: ep.anchor_contract.chain_id, address: ep.anchor_contract.address } : null));
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Receipt" wide description="This is everything Hollow keeps about the call. There is no prompt, no reply, no IP and no address in it.">
      {err ? <ErrorState error={err} /> : !r ? <Rows n={4} /> : (
        <div className="grid gap-4">
          <dl className="grid sm:grid-cols-2 gap-x-6 gap-y-3 m-0" style={{ fontSize: "var(--step-small)" }}>
            {Object.entries(r.fields).map(([k, v]) => <div key={k} className="grid gap-1"><dt className="label" style={{ color: "var(--fg-muted)" }}>{k}</dt><dd className="m-0 text-strong break-all num">{String(v)}</dd></div>)}
            <div className="grid gap-1 sm:col-span-2"><dt className="label" style={{ color: "var(--fg-muted)" }}>leaf</dt><dd className="m-0 break-all num">{r.leaf}</dd></div>
            <div className="grid gap-1"><dt className="label" style={{ color: "var(--fg-muted)" }}>epoch</dt><dd className="m-0">{r.epoch} · <StatusChip s={r.epoch_status} /></dd></div>
            <div className="grid gap-1"><dt className="label" style={{ color: "var(--fg-muted)" }}>anchor tx</dt><dd className="m-0">{r.anchor_tx ? <Hash v={r.anchor_tx} /> : "not yet"}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-2"><button className="pill pill-primary" onClick={verify}>Verify in my browser</button><Copy text={JSON.stringify(r, null, 2)} label="Copy receipt JSON" /></div>
          {steps && <ol className="m-0 p-0 grid" style={{ listStyle: "none" }} aria-live="polite">{steps.map((s, i) => (
            <li key={s.name} className="rule-t py-3 grid gap-1"><span className="text-strong"><span className="chip mr-2" data-tone={s.state === "ok" ? "ok" : s.state === "bad" ? "bad" : "warn"}>{s.state === "ok" ? "pass" : s.state === "bad" ? "fail" : "n/a"}</span>{i + 1}. {s.name}</span>{s.note && <span className="muted break-all" style={{ fontSize: "var(--step-micro)" }}>{s.note}</span>}</li>
          ))}</ol>}
        </div>
      )}
    </Dialog>
  );
}

