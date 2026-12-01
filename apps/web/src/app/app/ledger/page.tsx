"use client";
import { PageTitle } from "@/components/app/shell";
import { Empty, ErrorState, Money, Panel, Rows, when } from "@/components/ui/bits";
import { formatMicro, microFrom } from "@/lib/money";
import { useLedger } from "@/lib/queries";

export default function Ledger() {
  const q = useLedger();
  const rows = q.data?.data ?? [];
  const csv = () => {
    const lines = [["id", "at", "kind", "bucket", "amount_micro", "meta"], ...rows.map((r) => [r.id, r.at, r.kind, r.bucket, r.amount.micro, JSON.stringify(r.meta ?? {})])];
    const blob = new Blob([lines.map((l) => l.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n")], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "hollow-ledger.csv" });
    a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <PageTitle title="Ledger" aside={<button className="pill" onClick={csv} disabled={!rows.length}>Export CSV</button>}>
        Every movement of your money as a double-entry leg: a hold moves funds from available to held, a settle takes the charge and returns the rest. Legs of one transaction sum to zero.
      </PageTitle>
      <Panel title="Entries, newest first" pad={false}>
        {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={10} /> : rows.length === 0 ? <Empty title="No entries yet">Deposits, holds, settlements and withdrawals appear here.</Empty> : (
          <div className="overflow-auto" style={{ maxHeight: "72vh" }}><table className="table" style={{ minWidth: 760 }}>
            <thead style={{ position: "sticky", top: 0, background: "var(--bg-raised)" }}><tr><th>#</th><th>When</th><th>Kind</th><th>Bucket</th><th className="r">Amount</th><th>Reference</th></tr></thead>
            <tbody>{rows.map((r) => {
              const neg = microFrom(r.amount) < 0n;
              const ref = r.meta && (r.meta.callId ?? r.meta.withdrawalId ?? r.meta.tx ?? r.meta.reason);
              return (
                <tr key={r.id} title={r.meta ? JSON.stringify(r.meta) : undefined}>
                  <td className="muted num">{r.id}</td><td className="muted whitespace-nowrap">{when(r.at)}</td><td className="text-strong">{r.kind}</td><td>{r.bucket}</td>
                  <td className="r" style={{ color: neg ? "var(--fg)" : "var(--ok)" }}>{neg ? "" : "+"}<Money v={r.amount} /></td>
                  <td className="muted break-all">{ref ? String(ref) : "—"}{r.meta?.overage && r.meta.overage !== "0" ? ` · overage ${formatMicro(String(r.meta.overage))}` : ""}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Panel>
    </>
  );
}
