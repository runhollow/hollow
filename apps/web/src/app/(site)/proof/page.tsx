"use client";
import { PageHead } from "@/components/site/page-head";
import { Empty, ErrorState, Hash, Money, Rows, StatusChip, when } from "@/components/ui/bits";
import { Verifier } from "@/components/verify";
import { explorerTx } from "@/lib/chains";
import { useEpochs } from "@/lib/queries";

export default function ProofPage() {
  const { data, error, refetch } = useEpochs();
  const anchor = data?.anchor_contract;
  return (
    <>
      <PageHead label="Proof explorer" lines={["Every charge,", "on the record"]}>
        Each closed epoch&apos;s receipts form a Merkle tree; its root is anchored on {anchor ? <>ReceiptAnchor <Hash v={anchor.address} /> on chain {anchor.chain_id}</> : "the ReceiptAnchor contract"}. Rewards roots are posted the same way.
      </PageHead>
      <section data-theme="ink" className="pb-[var(--section-y)]">
        <div className="frame grid-12 gap-y-8">
          <div className="col-span-12 lg:col-span-7 panel overflow-x-auto">
            <div className="panel-h"><h2 className="label">Epochs</h2></div>
            {error ? <ErrorState error={error} retry={() => refetch()} /> : !data ? <Rows n={6} /> : data.data.length === 0 ? <Empty title="No closed epochs yet">An epoch closes when its period ends and it holds at least one call from a signed-in account. Trial calls without an account get no receipt. Its tree is built by the worker and its root anchored by the signer.</Empty> : (
              <table className="table" style={{ minWidth: 620 }}>
                <thead><tr><th>Epoch</th><th>Window</th><th className="r">Receipts</th><th>Root</th><th>Anchor</th><th className="r">Rewards</th></tr></thead>
                <tbody>{data.data.map((e) => (
                  <tr key={e.id}>
                    <td className="text-strong num">{e.id}</td>
                    <td className="muted">{when(e.starts_at)}</td>
                    <td className="r num">{e.receipts_count.toLocaleString()}</td>
                    <td><Hash v={e.receipts_root} /></td>
                    <td>{e.anchor_tx ? <Hash v={e.anchor_tx} href={anchor ? explorerTx(anchor.chain_id, e.anchor_tx) : null} /> : <StatusChip s={e.status} />}</td>
                    <td className="r">{e.rewards_total ? <Money v={e.rewards_total} /> : "—"}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
          <div className="col-span-12 lg:col-span-5 panel">
            <div className="panel-h"><h2 className="label">Verify a receipt</h2></div>
            <div className="panel-b"><Verifier /></div>
          </div>
        </div>
      </section>
    </>
  );
}
