"use client";
// The models and prices table, used by the /models page.
import Link from "next/link";
import { useState } from "react";
import { perMillion } from "@/lib/money";
import { useModels, useStatus } from "@/lib/queries";

/* ───────────── models and prices ───────────── */

export function ModelsSection({ full }: { full?: boolean }) {
  const { data, isError } = useModels();
  const status = useStatus();
  const [kind, setKind] = useState<string>("all");
  const list = (data?.data ?? []).filter((m) => kind === "all" || m.hollow.kind === kind).filter((m) => full || !m.id.startsWith("hollow-"));
  const price = (p: { input_per_1m?: number; output_per_1m?: number; per_unit?: number } | null, unit: string | null) =>
    !p ? "—" : p.per_unit !== undefined ? `${perMillion(p.per_unit)} / ${unit}` : `${perMillion(p.input_per_1m ?? 0)} · ${perMillion(p.output_per_1m ?? 0)}`;
  return (
    <section data-theme="fog" className="section" aria-labelledby="models-title" id="models">
      <div className="frame grid gap-12">
        <div className="grid-12 items-end gap-y-6" data-reveal>
          <h2 id="models-title" className="display display-2 col-span-12 lg:col-span-7"><span className="line">Models</span><span className="line">and prices</span></h2>
          <div className="col-span-12 lg:col-span-5 grid gap-4">
            <p className="mono-body" style={{ color: "var(--fg-strong)" }}>Per 1M tokens, input · output, or per unit for media. Where the maker publishes a list price we show it beside ours: the difference pays for the privacy layer, the receipts and the fallbacks.</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Filter by kind">
              {["all", "chat", "embedding", "image", "video", "audio"].map((k) => (
                <button key={k} role="radio" aria-checked={kind === k} className={`pill pill-sm ${kind === k ? "pill-primary" : ""}`} onClick={() => setKind(k)}>{k}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="overflow-x-auto" data-reveal>
          <table className="table" style={{ fontSize: "var(--step-body)", minWidth: 760 }}>
            <thead><tr><th>Model</th><th>Maker</th><th>Kind</th><th className="r">Context</th><th className="r">Hollow price</th><th className="r">List price</th><th>Now</th></tr></thead>
            <tbody>
              {isError && <tr><td colSpan={7}>The API didn&apos;t answer. Prices load from <code>/v1/models</code>.</td></tr>}
              {!data && !isError && <tr><td colSpan={7}>Loading the catalog…</td></tr>}
              {list.map((m) => {
                const st = status.data?.models.find((s) => s.id === m.id);
                const open = st?.hosts.some((h) => h.circuit_open);
                return (
                  <tr key={m.id}>
                    <td className="text-strong" style={{ fontFamily: "var(--font-sans)", fontSize: "1.0625rem" }}>{m.hollow.name}{m.hollow.tier === "sealed" && <span className="chip ml-2">sealed</span>}{m.hollow.free_trial && <span className="chip ml-2" data-tone="ok">free trial</span>}</td>
                    <td>{m.owned_by}</td>
                    <td>{m.hollow.kind}</td>
                    <td className="r num">{m.hollow.context ? `${(m.hollow.context / 1000).toLocaleString()}k` : "—"}</td>
                    <td className="r num text-strong">{price(m.hollow.price, m.hollow.unit)}</td>
                    <td className="r num muted">{price(m.hollow.list_price, m.hollow.unit)}</td>
                    <td><span className="chip" data-tone={m.hollow.available ? "ok" : open ? "bad" : "warn"}><span className="dot" aria-hidden />{m.hollow.available ? "live" : open ? "circuit open" : "not configured"}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!full && <Link href="/models" className="pill justify-self-start">All models and prices <span className="arrow" aria-hidden>→</span></Link>}
      </div>
    </section>
  );
}
