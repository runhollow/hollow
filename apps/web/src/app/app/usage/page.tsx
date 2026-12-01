"use client";
// Usage: what the account (or the org you act as) spent, by day and by model, against what the makers list.
// Settled calls only, days in UTC, from /api/me/usage. Gated by the shell (needs an account).
import Link from "next/link";
import { useMemo, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { SpendChart } from "@/components/app/spend-chart";
import { Empty, ErrorState, Money, Panel, Rows, Stat } from "@/components/ui/bits";
import { formatMicro, formatTokens, microFrom } from "@/lib/money";
import { useModels, useUsage } from "@/lib/queries";
import type { UsageRow } from "@/lib/api/types";

const RANGES = [7, 30, 90] as const;
const CALLS = "#2e2e2e";

type Agg = { model: string; calls: number; cost: bigint; list: bigint; listed: boolean; tin: bigint; tout: bigint; units: bigint };

function aggregate(rows: UsageRow[]) {
  const by = new Map<string, Agg>();
  for (const r of rows) {
    const a = by.get(r.model) ?? { model: r.model, calls: 0, cost: 0n, list: 0n, listed: false, tin: 0n, tout: 0n, units: 0n };
    a.calls += r.calls; a.cost += microFrom(r.cost); a.tin += BigInt(r.tokens_in); a.tout += BigInt(r.tokens_out); a.units += BigInt(r.units);
    if (r.list_cost) { a.list += microFrom(r.list_cost); a.listed = true; }
    by.set(r.model, a);
  }
  return [...by.values()].sort((a, b) => (b.cost === a.cost ? b.calls - a.calls : b.cost > a.cost ? 1 : -1));
}

const pct = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 1000n) / whole) / 10 : 0);

function csv(rows: UsageRow[]) {
  const head = "day,model,calls,tokens_in,tokens_out,units,cost_usd,list_cost_usd";
  const body = rows.map((r) => [r.day.slice(0, 10), r.model, r.calls, r.tokens_in, r.tokens_out, r.units, formatMicro(r.cost).replace("$", ""), r.list_cost ? formatMicro(r.list_cost).replace("$", "") : ""].join(","));
  return [head, ...body].join("\n");
}

export default function UsagePage() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const usage = useUsage(days);
  const models = useModels();
  const rows = useMemo(() => usage.data?.data ?? [], [usage.data]);
  const by = useMemo(() => aggregate(rows), [rows]);
  const name = (id: string) => models.data?.data.find((m) => m.id === id)?.hollow.name ?? id;
  const kindOf = (id: string) => models.data?.data.find((m) => m.id === id)?.hollow.kind ?? "other";

  const t = by.reduce((a, r) => ({ cost: a.cost + r.cost, list: a.list + (r.listed ? r.list : 0n), listedCost: a.listedCost + (r.listed ? r.cost : 0n), calls: a.calls + r.calls, tin: a.tin + r.tin, tout: a.tout + r.tout }), { cost: 0n, list: 0n, listedCost: 0n, calls: 0, tin: 0n, tout: 0n });
  const saved = t.list - t.listedCost;
  const hasList = t.list > 0n;

  // calls per day, oldest first, for the small chart
  const perDay = useMemo(() => {
    const out: { day: string; calls: number }[] = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i)).toISOString().slice(0, 10);
      out.push({ day: d, calls: rows.filter((r) => r.day.slice(0, 10) === d).reduce((a, r) => a + r.calls, 0) });
    }
    return out;
  }, [rows, days]);
  const maxCalls = Math.max(1, ...perDay.map((d) => d.calls));
  const busiest = perDay.reduce((a, d) => (d.calls > a.calls ? d : a), perDay[0] ?? { day: "", calls: 0 });

  // spend share by kind of model
  const kinds = useMemo(() => {
    const m = new Map<string, bigint>();
    for (const r of by) m.set(kindOf(r.model), (m.get(kindOf(r.model)) ?? 0n) + r.cost);
    return [...m.entries()].sort((a, b) => (b[1] > a[1] ? 1 : -1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [by, models.data]);

  function download() {
    const blob = new Blob([csv(rows)], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `hollow-usage-${days}d.csv` });
    a.click(); URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <PageTitle title="Usage" aside={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="group" aria-label="Range">
            {RANGES.map((d) => <button key={d} className={`pill pill-sm ${days === d ? "" : "pill-ghost"}`} aria-pressed={days === d} onClick={() => setDays(d)}>{d} days</button>)}
          </div>
          <button className="pill pill-sm" onClick={download} disabled={!rows.length}>Download CSV</button>
        </div>
      }>
        Settled calls only, grouped by day (UTC) and model. Prompts and replies are never stored, so this is everything Hollow knows about your calls.
      </PageTitle>

      {usage.error ? <ErrorState error={usage.error} retry={() => usage.refetch()} /> : !usage.data ? <Rows n={6} h={56} /> : t.calls === 0 ? (
        <Panel>
          <Empty title={`No settled calls in the last ${days} days`} action={<Link className="pill pill-primary" href="/app/playground">Open the playground</Link>}>Make a call from the playground or with an API key and it shows up here within seconds.</Empty>
        </Panel>
      ) : (
        <>
          <div className="panel grid sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Charged" value={<Money v={t.cost} compact />} sub={`${formatMicro(t.cost)} over ${t.calls.toLocaleString()} calls`} />
            <div className="sm:rule-l max-sm:rule-t"><Stat label="At list price" value={hasList ? <s className="muted" style={{ textDecorationThickness: 1 }}><Money v={t.list} compact /></s> : "—"} sub={hasList ? "what the makers list for the same calls" : "no list price on file for these models"} /></div>
            <div className="xl:rule-l max-xl:rule-t"><Stat label="Saved" tone={saved > 0n ? "ok" : undefined} value={hasList ? <Money v={saved > 0n ? saved : 0n} compact /> : "—"} sub={hasList ? `${pct(saved, t.list)}% under list` : "compared only where a list price exists"} /></div>
            <div className="sm:rule-l max-xl:rule-t"><Stat label="Tokens" value={formatTokens(t.tin + t.tout)} sub={`${formatTokens(t.tin)} in · ${formatTokens(t.tout)} out`} /></div>
          </div>

          <div className="grid gap-3 lg:grid-cols-12 items-start">
            <Panel title="Spend by day" className="lg:col-span-8" aside={<span className="muted" style={{ fontSize: "var(--step-micro)" }}>hover a day for its models</span>}>
              <SpendChart rows={rows} days={days} />
            </Panel>
            <div className="grid gap-3 lg:col-span-4">
              <Panel title="Calls by day" aside={<span className="muted num" style={{ fontSize: "var(--step-micro)" }}>busiest {busiest.day.slice(5)} · {busiest.calls}</span>}>
                <svg viewBox="0 0 300 110" className="w-full h-auto" role="img" aria-label={`${t.calls} calls over ${days} days, busiest day ${busiest.day} with ${busiest.calls}`}>
                  <line x1="0" x2="300" y1="100" y2="100" stroke="var(--line)" />
                  {perDay.map((d, i) => {
                    const w = 300 / perDay.length, h = (d.calls / maxCalls) * 92;
                    return (
                      <g key={d.day}>
                        <rect x={i * w} y={0} width={w} height={100} fill="transparent"><title>{`${d.day}: ${d.calls} call${d.calls === 1 ? "" : "s"}`}</title></rect>
                        {d.calls > 0 && <rect x={i * w + Math.min(1, w * 0.15)} y={100 - Math.max(2, h)} width={Math.max(1, w - Math.min(2, w * 0.3))} height={Math.max(2, h)} rx={Math.min(2, w / 3)} fill={CALLS} pointerEvents="none" />}
                      </g>
                    );
                  })}
                </svg>
                <p className="muted mt-2 num" style={{ fontSize: "var(--step-micro)" }}>{(t.calls / days).toFixed(1)} calls a day on average</p>
              </Panel>
              <Panel title="Spend by kind">
                <ul className="m-0 p-0 grid gap-3" style={{ listStyle: "none" }}>
                  {kinds.map(([k, c]) => (
                    <li key={k} className="grid gap-1" style={{ fontSize: "var(--step-small)" }}>
                      <span className="flex justify-between gap-3"><span className="capitalize text-strong">{k}</span><span className="num muted"><Money v={c} /> · {pct(c, t.cost)}%</span></span>
                      <span className="block h-[6px] rounded-full" style={{ background: "var(--ink-800)" }} aria-hidden><span className="block h-full rounded-full" style={{ width: `${Math.max(2, pct(c, t.cost))}%`, background: CALLS }} /></span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </div>

          <Panel title="By model" pad={false} aside={<span className="muted" style={{ fontSize: "var(--step-micro)" }}>most spend first</span>}>
            <div className="overflow-x-auto">
              <table className="table" style={{ minWidth: 860 }}>
                <thead><tr><th>Model</th><th className="r">Calls</th><th className="r">Tokens in</th><th className="r">Tokens out</th><th className="r">Units</th><th className="r">Charged</th><th className="r">At list</th><th className="r">Saved</th><th className="r">Share</th></tr></thead>
                <tbody>
                  {by.map((r) => (
                    <tr key={r.model}>
                      <td><Link href={`/app/models/${encodeURIComponent(r.model)}`} className="text-strong hover:underline underline-offset-4">{name(r.model)}</Link><div className="muted num" style={{ fontSize: "var(--step-micro)" }}>{r.model}</div></td>
                      <td className="r num">{r.calls.toLocaleString()}</td>
                      <td className="r num">{formatTokens(r.tin)}</td>
                      <td className="r num">{formatTokens(r.tout)}</td>
                      <td className="r num">{r.units > 0n ? formatTokens(r.units) : "—"}</td>
                      <td className="r num text-strong"><Money v={r.cost} /></td>
                      <td className="r num muted">{r.listed ? <s><Money v={r.list} /></s> : "—"}</td>
                      <td className="r num" style={{ color: r.listed && r.list > r.cost ? "var(--ok)" : undefined }}>{r.listed ? <Money v={r.list > r.cost ? r.list - r.cost : 0n} /> : "—"}</td>
                      <td className="r num muted">{pct(r.cost, t.cost)}%</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td className="text-strong">Total</td><td className="r num text-strong">{t.calls.toLocaleString()}</td><td className="r num">{formatTokens(t.tin)}</td><td className="r num">{formatTokens(t.tout)}</td><td /><td className="r num text-strong"><Money v={t.cost} /></td><td className="r num muted">{hasList ? <s><Money v={t.list} /></s> : "—"}</td><td className="r num" style={{ color: saved > 0n ? "var(--ok)" : undefined }}>{hasList ? <Money v={saved > 0n ? saved : 0n} /> : "—"}</td><td className="r num muted">100%</td></tr></tfoot>
              </table>
            </div>
          </Panel>

          <p className="muted" style={{ fontSize: "var(--step-micro)" }}>Every call here has a receipt in <Link href="/app/logs" className="underline">Logs</Link> that you can check against the chain on the <Link href="/app/proof" className="underline">proof explorer</Link>. Money moves are in the <Link href="/app/ledger" className="underline">ledger</Link>.</p>
        </>
      )}
    </>
  );
}
