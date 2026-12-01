"use client";
import { PageHead } from "@/components/site/page-head";
import { Chip, Empty, ErrorState, Hash, Rows } from "@/components/ui/bits";
import { useStatus } from "@/lib/queries";
import { formatTokens } from "@/lib/money";

export default function StatusPage() {
  const { data, error, refetch, dataUpdatedAt } = useStatus();
  const up = data?.models.filter((m) => m.available).length ?? 0;
  return (
    <>
      <PageHead label="Status" lines={data ? [`${up} of ${data.models.length}`, "models live"] : ["System", "status"]}>
        Each model&apos;s hosts and their circuit breakers, the chain indexer&apos;s cursors, the last closed epoch and queue depth. Refreshes every 30 seconds{dataUpdatedAt ? `; last read ${new Date(dataUpdatedAt).toLocaleTimeString()}` : ""}.
      </PageHead>
      <section data-theme="ink" className="pb-[var(--section-y)]">
        <div className="frame grid gap-8">
          {error ? <div className="panel"><ErrorState error={error} retry={() => refetch()} /></div> : !data ? <div className="panel"><Rows n={6} /></div> : (
            <>
              <div className="panel overflow-x-auto">
                <table className="table" style={{ minWidth: 640 }}>
                  <thead><tr><th>Model</th><th>Hosts (route order)</th><th>State</th></tr></thead>
                  <tbody>
                    {data.models.map((m) => (
                      <tr key={m.id}>
                        <td className="text-strong">{m.id}</td>
                        <td><div className="flex flex-wrap gap-2">{m.hosts.map((h, i) => <Chip key={i} tone={h.circuit_open ? "bad" : h.configured ? "ok" : undefined}>{h.adapter}{h.circuit_open ? " · open" : h.configured ? "" : " · no key"}</Chip>)}</div></td>
                        <td><Chip tone={m.available ? "ok" : "warn"} live={m.available}>{m.available ? "serving" : "unavailable"}</Chip></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <div className="panel"><div className="panel-h"><h2 className="label">Chain indexer</h2></div>
                  {data.chains.length ? <table className="table"><tbody>{data.chains.map((c) => <tr key={c.chain_id + c.stream}><td>{c.chain_id} · {c.stream}</td><td className="r num">{formatTokens(c.block)}</td></tr>)}</tbody></table> : <Empty title="No chains configured">The indexer starts when CHAINS_JSON lists a chain.</Empty>}
                </div>
                <div className="panel"><div className="panel-h"><h2 className="label">Last closed epoch</h2></div>
                  {data.last_epoch ? <div className="panel-b grid gap-2"><p className="text-strong">Epoch {data.last_epoch.id} · {data.last_epoch.status}</p><p>Root {data.last_epoch.receipts_root ? <Hash v={data.last_epoch.receipts_root} /> : "—"}</p><p>Anchor tx {data.last_epoch.anchor_tx ? <Hash v={data.last_epoch.anchor_tx} /> : "pending"}</p></div> : <Empty title="No epoch closed yet">Epochs close daily; the worker builds the tree and the signer anchors its root.</Empty>}
                </div>
                <div className="panel"><div className="panel-h"><h2 className="label">Queues</h2></div>
                  {data.queues.length ? <table className="table"><tbody>{data.queues.map((q) => <tr key={q.queue + q.status}><td>{q.queue}</td><td><Chip tone={q.status === "dead" ? "bad" : "warn"}>{q.status}</Chip></td><td className="r num">{q.count}</td></tr>)}</tbody></table> : <Empty title="Nothing waiting">No pending, running or dead jobs.</Empty>}
                </div>
              </div>
              <p className="muted" style={{ fontSize: "var(--step-micro)" }}>Build {data.build}</p>
            </>
          )}
        </div>
      </section>
    </>
  );
}
