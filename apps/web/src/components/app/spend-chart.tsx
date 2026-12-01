"use client";
// Daily spend, one series in the accent blue (#2e2e2e, about 6:1 against the white panel, so bars and the
// focus ring read without colour help). Per-bar hover and focus tooltip with the per-model breakdown; a table view for screen readers.
import { useMemo, useState } from "react";
import type { UsageRow } from "@/lib/api/types";
import { formatMicro, microFrom } from "@/lib/money";

const BAR = "#2e2e2e", BAR_HOVER = "#111111";

export function SpendChart({ rows, days = 30 }: { rows: UsageRow[]; days?: number }) {
  const series = useMemo(() => {
    const out: { day: string; total: bigint; calls: number; by: { model: string; cost: bigint; calls: number }[] }[] = [];
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i)).toISOString().slice(0, 10);
      const r = rows.filter((x) => x.day.slice(0, 10) === d);
      out.push({ day: d, total: r.reduce((a, x) => a + microFrom(x.cost), 0n), calls: r.reduce((a, x) => a + x.calls, 0), by: r.map((x) => ({ model: x.model, cost: microFrom(x.cost), calls: x.calls })).sort((a, b) => (b.cost > a.cost ? 1 : -1)) });
    }
    return out;
  }, [rows, days]);
  const max = series.reduce((m, s) => (s.total > m ? s.total : m), 0n);
  const [hover, setHover] = useState<number | null>(null);
  const W = 720, H = 220, padL = 56, padB = 24, padT = 12;
  const bw = (W - padL) / series.length;
  const y = (v: bigint) => (max === 0n ? 0 : Number((v * 10_000n) / max) / 10_000) * (H - padB - padT);
  const ticks = max === 0n ? [0n] : [0n, max / 2n, max];
  const h = hover !== null ? series[hover] : null;

  return (
    <figure className="m-0 grid gap-3">
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Daily spend over the last ${days} days. Highest day ${formatMicro(max)}.`}>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={padL} x2={W} y1={H - padB - y(t)} y2={H - padB - y(t)} stroke="var(--line)" strokeWidth={1} strokeDasharray={i ? "2 4" : undefined} />
              <text x={padL - 8} y={H - padB - y(t) + 4} textAnchor="end" fontSize={10} fill="var(--fg-muted)" fontFamily="var(--font-mono)">{formatMicro(t, { compact: true })}</text>
            </g>
          ))}
          {series.map((s, i) => {
            const hgt = Math.max(s.total > 0n ? 2 : 0, y(s.total));
            const x = padL + i * bw + 1, w = Math.max(2, bw - 2);
            return (
              <g key={s.day}>
                <rect x={padL + i * bw} y={padT} width={bw} height={H - padB - padT} fill="transparent"
                  tabIndex={0} role="button" aria-label={`${s.day}: ${formatMicro(s.total)} over ${s.calls} calls`}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} style={{ outline: "none" }} />
                {hgt > 0 && <path pointerEvents="none" fill={hover === i ? BAR_HOVER : BAR} d={`M${x},${H - padB} v${-Math.max(0, hgt - 4)} q0,-4 4,-4 h${Math.max(0, w - 8)} q4,0 4,4 v${Math.max(0, hgt - 4)} z`} />}
                {(i === 0 || i === series.length - 1 || i === Math.floor(series.length / 2)) && (
                  <text x={padL + i * bw + bw / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="var(--fg-muted)" fontFamily="var(--font-mono)">{s.day.slice(5)}</text>
                )}
              </g>
            );
          })}
        </svg>
        {h && (
          <div className="panel absolute pointer-events-none" role="tooltip" style={{ left: `${((padL + (hover! + 0.5) * bw) / W) * 100}%`, top: 0, transform: `translateX(${hover! > series.length / 2 ? "-105%" : "5%"})`, padding: "0.6rem 0.75rem", minWidth: 200, fontSize: "var(--step-micro)", boxShadow: "0 12px 30px -12px rgba(17, 17, 17,.25)", background: "var(--ink-850)" }}>
            <p className="text-strong">{new Date(h.day + "T00:00:00Z").toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" })}</p>
            <p className="mt-1 num">{formatMicro(h.total)} · {h.calls} calls</p>
            {h.by.slice(0, 5).map((b) => <p key={b.model} className="mt-1 flex justify-between gap-4 muted"><span>{b.model}</span><span className="num">{formatMicro(b.cost)}</span></p>)}
          </div>
        )}
      </div>
      <details>
        <summary className="label cursor-pointer" style={{ color: "var(--fg-muted)" }}>Table view</summary>
        <table className="table mt-2"><thead><tr><th>Day</th><th className="r">Calls</th><th className="r">Spend</th></tr></thead>
          <tbody>{series.filter((s) => s.calls).map((s) => <tr key={s.day}><td>{s.day}</td><td className="r num">{s.calls}</td><td className="r num">{formatMicro(s.total)}</td></tr>)}</tbody></table>
      </details>
    </figure>
  );
}
