"use client";
// Logs: one row per call, the last 200, straight from the billing table. There is no prompt, reply, IP or user
// agent to show because Hollow never stores them. Filters run in the browser; a row opens its receipt and the
// in-browser Merkle and anchor check. Gated by the shell (needs an account).
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { ReceiptDrawer } from "@/components/app/receipt";
import { Empty, ErrorState, Hash, Money, Panel, Rows, StatusChip, when } from "@/components/ui/bits";
import type { Activity } from "@/lib/api/types";
import { formatMicro, formatTokens } from "@/lib/money";
import { useActivity, useModels } from "@/lib/queries";

const LIMIT = 200;
const SOURCE: Record<string, string> = { api: "API key", app: "App", trial: "Free trial", x402: "x402" };
const STATUS_ORDER = ["settled", "held", "failed", "released"];
const STATUS_NOTE: Record<string, string> = { settled: "charged and receipted", held: "still running", failed: "nothing charged", released: "hold returned" };

const ms = (c: Activity) => (c.settled_at ? new Date(c.settled_at).getTime() - new Date(c.created_at).getTime() : null);
const dur = (v: number | null) => (v == null ? "—" : v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(v < 10_000 ? 2 : 1)} s`);

const COLS: [string, (c: Activity) => unknown][] = [
  ["time", (c) => c.created_at], ["call_id", (c) => c.id], ["model", (c) => c.model_id], ["kind", (c) => c.kind], ["source", (c) => c.source],
  ["key", (c) => c.key_name ?? ""], ["host", (c) => c.provider ?? ""], ["tokens_in", (c) => c.tok_in], ["tokens_out", (c) => c.tok_out], ["units", (c) => c.units],
  ["held_usd", (c) => (c.held_micro ? formatMicro(c.held_micro).replace("$", "") : "")], ["charged_usd", (c) => formatMicro(c.cost_micro).replace("$", "")],
  ["list_usd", (c) => (c.list_cost_micro ? formatMicro(c.list_cost_micro).replace("$", "") : "")], ["discount_bps", (c) => c.discount_bps],
  ["duration_ms", (c) => ms(c) ?? ""], ["epoch", (c) => c.epoch ?? ""], ["leaf", (c) => c.leaf ?? ""], ["status", (c) => c.status],
];
const cell = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

function Inner() {
  const [live, setLive] = useState(false);
  const q = useActivity(LIMIT, live ? 5000 : false);
  const models = useModels();
  const params = useSearchParams();
  const router = useRouter();
  const open = params.get("call");
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [model, setModel] = useState("");
  const [source, setSource] = useState("");

  const calls = useMemo(() => q.data?.data ?? [], [q.data]);
  const name = (id: string) => models.data?.data.find((m) => m.id === id)?.hollow.name ?? id;
  const opts = (f: (c: Activity) => string) => [...new Set(calls.map(f))].sort();
  const counts = useMemo(() => calls.reduce<Record<string, number>>((a, c) => ({ ...a, [c.status]: (a[c.status] ?? 0) + 1 }), {}), [calls]);
  const t = text.trim().toLowerCase();
  const rows = calls.filter((c) => (!status || c.status === status) && (!model || c.model_id === model) && (!source || c.source === source)
    && (!t || c.id.startsWith(t) || c.model_id.toLowerCase().includes(t) || (c.key_name ?? "").toLowerCase().includes(t) || (c.leaf ?? "").toLowerCase().startsWith(t)));
  const filtered = !!(t || status || model || source);
  const spent = rows.reduce((a, c) => a + BigInt(c.cost_micro), 0n);

  function exportCsv() {
    const csv = [COLS.map((c) => c[0]).join(","), ...rows.map((r) => COLS.map(([, f]) => cell(f(r))).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `hollow-logs-${new Date().toISOString().slice(0, 10)}.csv` }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <PageTitle title="Logs" aside={
        <div className="flex flex-wrap items-center gap-2">
          <button className="pill pill-sm" aria-pressed={live} onClick={() => setLive(!live)} style={live ? { borderColor: "var(--accent)", color: "var(--accent-text)" } : undefined}>
            <span className={`dot ${live ? "live" : ""}`} aria-hidden style={{ color: live ? "var(--ok)" : "var(--fg-muted)" }} />{live ? "Live, every 5 s" : "Go live"}
          </button>
          <button className="pill pill-sm" onClick={() => q.refetch()} disabled={q.isFetching}>{q.isFetching ? "Refreshing…" : "Refresh"}</button>
          <button className="pill pill-sm pill-primary" onClick={exportCsv} disabled={!rows.length}>Export CSV</button>
        </div>
      }>
        Your last {LIMIT} calls. Hollow keeps one billing row per call: model, tokens, price and receipt. Never the prompt, the reply, your IP or your user agent, so there is nothing else to log.
      </PageTitle>

      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={8} /> : (
        <>
          <div className="mdl-kinds" role="group" aria-label="Filter by status">
            {STATUS_ORDER.filter((s) => counts[s]).map((s) => (
              <button key={s} className="mdl-kind" aria-pressed={status === s} onClick={() => setStatus(status === s ? "" : s)}>
                <b className="num">{counts[s]}</b><span>{s}</span>{STATUS_NOTE[s]}
              </button>
            ))}
          </div>

          <Panel pad={false}
            title={filtered ? `${rows.length} of ${calls.length} calls` : `All ${calls.length} calls`}
            aside={<span className="muted num" style={{ fontSize: "var(--step-micro)" }}>{rows.length ? <><Money v={spent} /> charged in view</> : null}</span>}>
            <div className="flex flex-wrap items-center gap-2 rule-b" style={{ padding: "0.7rem 1.1rem" }}>
              <label className="con-search-box" style={{ flex: "1 1 240px", maxWidth: 360, height: 34 }}>
                <span className="sr-only">Search by call id, model, key or receipt leaf</span>
                <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Call id, model, key or leaf" spellCheck={false} />
              </label>
              <select className="select" aria-label="Filter by model" style={{ minHeight: 34, width: "auto" }} value={model} onChange={(e) => setModel(e.target.value)}>
                <option value="">Any model</option>{opts((c) => c.model_id).map((x) => <option key={x} value={x}>{name(x)}</option>)}
              </select>
              <select className="select" aria-label="Filter by source" style={{ minHeight: 34, width: "auto" }} value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">Any source</option>{opts((c) => c.source).map((x) => <option key={x} value={x}>{SOURCE[x] ?? x}</option>)}
              </select>
              <select className="select" aria-label="Filter by status" style={{ minHeight: 34, width: "auto" }} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Any status</option>{opts((c) => c.status).map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
              {filtered && <button className="pill pill-sm pill-ghost" onClick={() => { setText(""); setStatus(""); setModel(""); setSource(""); }}>Clear</button>}
            </div>
            {rows.length === 0 ? <Empty title={calls.length ? "Nothing matches these filters" : "No calls yet"}>{calls.length ? "Clear a filter to see more." : "Calls from the app, your API keys and x402 payments show up here as they happen."}</Empty> : (
              <div className="overflow-auto" style={{ maxHeight: "68vh" }}>
                <table className="table" style={{ minWidth: 1180 }}>
                  <thead style={{ position: "sticky", top: 0, zIndex: 1, background: "var(--bg-raised)" }}>
                    <tr><th>Time</th><th>Call</th><th>Model</th><th>Source</th><th>Host</th><th className="r">Tokens / units</th><th className="r">Held</th><th className="r">Charged</th><th className="r">List</th><th className="r">Took</th><th>Receipt</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((c) => (
                      <tr key={c.id} className="cursor-pointer" onClick={() => router.push(`?call=${c.id}`)}>
                        <td className="muted whitespace-nowrap">{when(c.created_at)}</td>
                        <td><button className="underline decoration-dotted underline-offset-4" onClick={(e) => { e.stopPropagation(); router.push(`?call=${c.id}`); }} aria-label={`Open the receipt for call ${c.id}`}><Hash v={c.id} a={8} b={0} /></button></td>
                        <td style={{ minWidth: 160 }}><span className="text-strong">{name(c.model_id)}</span><div className="muted capitalize" style={{ fontSize: "var(--step-micro)" }}>{c.kind}</div></td>
                        <td>{c.key_name ? <span className="chip">{c.key_name}</span> : <span className="muted">{SOURCE[c.source] ?? c.source}</span>}</td>
                        <td className="muted">{c.provider ?? "—"}</td>
                        <td className="r num">{c.units !== "0" ? `${formatTokens(c.units)} u` : `${formatTokens(c.tok_in)} / ${formatTokens(c.tok_out)}`}</td>
                        <td className="r muted">{c.held_micro ? <Money v={c.held_micro} /> : "—"}</td>
                        <td className="r text-strong"><Money v={c.cost_micro} />{c.discount_bps ? <span className="muted"> −{c.discount_bps / 100}%</span> : null}</td>
                        <td className="r muted">{c.list_cost_micro ? <s><Money v={c.list_cost_micro} /></s> : "—"}</td>
                        <td className="r num muted">{dur(ms(c))}</td>
                        <td className="num" style={{ fontSize: "var(--step-micro)" }}>{c.leaf ? <span title={c.leaf}>epoch {c.epoch}</span> : <span className="muted">—</span>}</td>
                        <td><StatusChip s={c.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <p className="muted" style={{ fontSize: "var(--step-micro)" }}>Held is the worst case reserved when the call started; the difference returned when it settled. Click a row for its receipt and check it against the chain in this browser.</p>
        </>
      )}
      {open && <ReceiptDrawer id={open} onClose={() => router.push("/app/logs")} />}
    </>
  );
}

export default function Logs() { return <Suspense><Inner /></Suspense>; }
