"use client";
import Link from "next/link";
import { PageTitle } from "@/components/app/shell";
import { Empty, ErrorState, Hash, Money, Panel, Rows, StatusChip, when } from "@/components/ui/bits";
import { Verifier } from "@/components/verify";
import { explorerTx } from "@/lib/chains";
import { useEpochs } from "@/lib/queries";

export default function AppProof() {
  const { data, error, refetch } = useEpochs();
  const anchor = data?.anchor_contract;
  return (
    <>
      <PageTitle title="Proof" aside={<Link href="/app/logs" className="pill">Pick a call from logs</Link>}>
        Check that a charge is in the epoch&apos;s Merkle tree and that the tree&apos;s root is the one anchored on chain. Your browser does every step; Hollow only supplies the data.
      </PageTitle>
      <div className="grid xl:grid-cols-[minmax(0,1fr)_440px] gap-6 items-start">
        <Panel title="Epochs" pad={false}>
          {error ? <ErrorState error={error} retry={() => refetch()} /> : !data ? <Rows n={6} /> : data.data.length === 0 ? <Empty title="No closed epochs yet">An epoch closes when its period ends and it holds at least one call from a signed-in account.</Empty> : (
            <div className="overflow-x-auto"><table className="table" style={{ minWidth: 620 }}>
              <thead><tr><th>Epoch</th><th>Opened</th><th className="r">Receipts</th><th>Root</th><th>Anchor</th><th className="r">Rewards</th></tr></thead>
              <tbody>{data.data.map((e) => (
                <tr key={e.id}>
                  <td className="text-strong num">{e.id}</td><td className="muted">{when(e.starts_at)}</td><td className="r num">{e.receipts_count.toLocaleString()}</td>
                  <td><Hash v={e.receipts_root} /></td>
                  <td>{e.anchor_tx ? <Hash v={e.anchor_tx} href={anchor ? explorerTx(anchor.chain_id, e.anchor_tx) : null} /> : <StatusChip s={e.status} />}</td>
                  <td className="r">{e.rewards_total ? <Money v={e.rewards_total} /> : "—"}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </Panel>
        <Panel title="Verify a receipt"><Verifier /></Panel>
      </div>
    </>
  );
}
