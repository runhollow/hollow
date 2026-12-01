"use client";
// Model catalog: every model the gateway lists, with what it costs here and against the list price. Public.
// Kind (?kind=), search ("/" to focus), maker, sort and cards or list.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { Chip, ErrorState, Rows } from "@/components/ui/bits";
import { ModelTags, UNIT_NOTE, headline, priceLine, saving } from "@/components/app/models";
import { perMillion } from "@/lib/money";
import { useModels } from "@/lib/queries";

const KINDS = ["chat", "embedding", "image", "video", "audio"] as const;
type Kind = (typeof KINDS)[number];
const VIEW_KEY = "hollow.models.view";
type Sort = "saving" | "price" | "name";

export default function ModelsPage() {
  const models = useModels();
  const [q, setQ] = useState("");
  const [kind, setKindState] = useState<Kind | null>(null);
  const [maker, setMaker] = useState("");
  const [freeOnly, setFreeOnly] = useState(false);
  const [underList, setUnderList] = useState(false);
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [sort, setSort] = useState<Sort>("price");
  const [view, setViewState] = useState<"cards" | "list">("cards");
  const find = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (localStorage.getItem(VIEW_KEY) === "list") setViewState("list");
    const k = new URLSearchParams(window.location.search).get("kind") as Kind | null;
    if (k && KINDS.includes(k)) setKindState(k);
    // "/" jumps to the search box, unless you are typing somewhere already
    const on = (e: KeyboardEvent) => {
      if (e.key === "/" && !e.metaKey && !e.ctrlKey && !(e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]"))) { e.preventDefault(); find.current?.focus(); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  const setView = (v: "cards" | "list") => { setViewState(v); localStorage.setItem(VIEW_KEY, v); };
  const setKind = (k: Kind | null) => { setKindState(k); history.replaceState(null, "", k ? `/app/models?kind=${k}` : "/app/models"); };

  const all = useMemo(() => models.data?.data ?? [], [models.data]);
  const makers = useMemo(() => [...new Set(all.map((m) => m.owned_by))].sort((a, b) => a.localeCompare(b)), [all]);
  const listed = all.filter((m) => (saving(m) ?? 0) > 0);
  const half = all.filter((m) => (saving(m) ?? 0) >= 50).length;
  const free = all.filter((m) => m.hollow.free_trial && m.hollow.available);
  const live = all.filter((m) => m.hollow.available).length;

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return all
      .filter((m) => (!kind || m.hollow.kind === kind) && (!maker || m.owned_by === maker) && (!freeOnly || m.hollow.free_trial) && (!underList || (saving(m) ?? 0) > 0)
        && (!onlineOnly || m.hollow.available) && (!t || `${m.hollow.name} ${m.id} ${m.owned_by}`.toLowerCase().includes(t)))
      .sort((a, b) => sort === "name" ? a.hollow.name.localeCompare(b.hollow.name)
        : sort === "saving" ? (saving(b) ?? -1) - (saving(a) ?? -1) || a.hollow.name.localeCompare(b.hollow.name)
        : Number(b.hollow.available) - Number(a.hollow.available) || (headline(a.hollow.price) ?? 0) - (headline(b.hollow.price) ?? 0));
  }, [all, q, kind, maker, freeOnly, underList, onlineOnly, sort]);
  const filtered = !!(q.trim() || kind || maker || freeOnly || underList || onlineOnly);
  const clear = () => { setQ(""); setKind(null); setMaker(""); setFreeOnly(false); setUnderList(false); setOnlineOnly(false); };
  const toggle = (on: boolean, set: (v: boolean) => void, label: string) => (
    <button className="pill pill-sm" aria-pressed={on} onClick={() => set(!on)} style={on ? { borderColor: "var(--accent)", color: "var(--accent-text)" } : undefined}>{label}</button>
  );

  return (
    <>
      <PageTitle title="Models" aside={
        <div className="flex flex-wrap items-center gap-2">
          {models.data && <span className="muted num" style={{ fontSize: "var(--step-small)" }}>{live} of {all.length} online</span>}
          <Link href="/app/playground" className="pill pill-sm pill-primary">Open playground</Link>
        </div>
      }>
        {models.data ? `${all.length} models from ${makers.length} makers behind one key${listed.length ? `, ${listed.length} of them under their maker's list price` : ""}.` : "Every model behind the gateway."} Prices are per million tokens unless the model bills per unit.
      </PageTitle>

      {models.isPending ? <Rows n={6} h={64} /> : models.error ? <ErrorState error={models.error} retry={() => models.refetch()} /> : (
        <>
          <div className="grid gap-3 lg:grid-cols-12 items-stretch">
            <section className="panel panel-b grid gap-4 lg:col-span-8 content-start" aria-labelledby="find-h">
              <div className="flex items-baseline justify-between gap-3"><h2 id="find-h" className="label" style={{ color: "var(--fg-strong)" }}>Find a model</h2><span className="muted" style={{ fontSize: "var(--step-micro)" }}>by name, ID or maker, or pick a kind</span></div>
              <label className="con-search-box" style={{ maxWidth: "none" }}>
                <span className="sr-only">Search models</span>
                <input ref={find} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, ID or maker" spellCheck={false} />
                <kbd aria-hidden>/</kbd>
              </label>
              <div className="mdl-kinds" role="group" aria-label="Filter by kind">
                <button className="mdl-kind" aria-pressed={!kind} onClick={() => setKind(null)}><b className="num">{all.length}</b><span>All</span>{makers.length} makers · one key</button>
                {KINDS.map((k) => {
                  const xs = all.filter((m) => m.hollow.kind === k);
                  if (!xs.length) return null;
                  const low = Math.min(...xs.map((m) => headline(m.hollow.price) ?? Infinity));
                  return (
                    <button key={k} className="mdl-kind" aria-pressed={kind === k} onClick={() => setKind(kind === k ? null : k)}>
                      <b className="num">{xs.length}</b><span>{k}</span>from {perMillion(low)} {UNIT_NOTE[k]} · {xs.filter((m) => m.hollow.available).length} online
                    </button>
                  );
                })}
              </div>
            </section>
            <div className="grid gap-3 lg:col-span-4">
              <section className="panel panel-b grid gap-2 content-start" aria-labelledby="ul-h">
                <h2 id="ul-h" className="label" style={{ color: "var(--fg-muted)" }}>Under list price</h2>
                <p className="num text-strong" style={{ fontSize: "clamp(1.6rem, 1.2rem + 1.2vw, 2.4rem)", letterSpacing: "-0.03em", lineHeight: 1 }}>{listed.length}<span className="muted" style={{ fontSize: "var(--step-small)", letterSpacing: 0 }}> of {all.length}</span></p>
                <p className="muted" style={{ fontSize: "var(--step-micro)" }}>{listed.length ? `${half} cost half of list or less. ` : ""}Compared only where the maker publishes a price.</p>
              </section>
              <section className="panel panel-b grid gap-2 content-start" aria-labelledby="free-h">
                <div className="flex items-baseline justify-between gap-3"><h2 id="free-h" className="label" style={{ color: "var(--fg-muted)" }}>Free to try</h2><span className="muted" style={{ fontSize: "var(--step-micro)" }}>no wallet needed</span></div>
                {free.length ? (
                  <ul className="m-0 p-0 flex flex-wrap gap-2" style={{ listStyle: "none" }}>
                    {free.map((m) => <li key={m.id}><Link href={`/app/playground?model=${encodeURIComponent(m.id)}`} className="pill pill-sm">{m.hollow.name} <span className="arrow">→</span></Link></li>)}
                  </ul>
                ) : <p className="muted" style={{ fontSize: "var(--step-micro)" }}>None online right now.</p>}
              </section>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-strong mr-auto" style={{ fontSize: "var(--step-body)", fontWeight: 500 }}>{filtered ? `${shown.length} of ${all.length} models` : `All ${all.length} models`}</h2>
            {toggle(freeOnly, setFreeOnly, "Free to try")}
            {listed.length > 0 && toggle(underList, setUnderList, "Under list")}
            {toggle(onlineOnly, setOnlineOnly, "Online")}
            <select className="select" aria-label="Maker" style={{ minHeight: 32, width: "auto" }} value={maker} onChange={(e) => setMaker(e.target.value)}>
              <option value="">Any maker</option>{makers.map((x) => <option key={x}>{x}</option>)}
            </select>
            <select className="select" aria-label="Sort" style={{ minHeight: 32, width: "auto" }} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="price">Cheapest first</option>{listed.length > 0 && <option value="saving">Biggest saving first</option>}<option value="name">By name</option>
            </select>
            <div className="flex gap-1" role="group" aria-label="View">
              {(["cards", "list"] as const).map((v) => <button key={v} className={`pill pill-sm ${view === v ? "" : "pill-ghost"}`} aria-pressed={view === v} onClick={() => setView(v)} style={{ textTransform: "capitalize" }}>{v}</button>)}
            </div>
          </div>

          {shown.length === 0 ? (
            <p className="muted">No model matches. <button className="underline" onClick={clear}>Clear the filters</button></p>
          ) : view === "cards" ? (
            <div className="mdl-grid">
              {shown.map((m) => {
                const s = saving(m);
                return (
                  <Link key={m.id} href={`/app/models/${encodeURIComponent(m.id)}`} className="mdl-card" data-off={!m.hollow.available}>
                    <div className="grid gap-1">
                      <div className="flex items-baseline justify-between gap-3"><b className="text-strong truncate" style={{ fontWeight: 500 }}>{m.hollow.name}</b><span className="muted capitalize" style={{ fontSize: "var(--step-micro)" }}>{m.hollow.kind}</span></div>
                      <p className="muted num truncate" style={{ fontSize: "var(--step-micro)" }}>{m.owned_by}{m.hollow.context ? ` · ${Math.round(m.hollow.context / 1000)}K context` : ""} · {m.id}</p>
                    </div>
                    <ModelTags m={m} />
                    <div className="mdl-price">
                      <span>Here<b className="num">{priceLine(m.hollow.price, m.hollow.unit)}</b></span>
                      <span>List{s !== null && s > 0 ? <> · <span style={{ color: "var(--accent-text)" }}>−{s}%</span></> : null}<b className="num">{m.hollow.list_price ? <s className="muted">{priceLine(m.hollow.list_price, m.hollow.unit)}</s> : "—"}</b></span>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="panel overflow-x-auto">
              <table className="table w-full" style={{ minWidth: 820 }}>
                <thead><tr><th>Model</th><th>Kind</th><th>Tier</th><th>Context</th><th>Price here</th><th>List price</th><th className="r">Saving</th><th>Status</th></tr></thead>
                <tbody>
                  {shown.map((m) => {
                    const s = saving(m);
                    return (
                      <tr key={m.id}>
                        <td><Link href={`/app/models/${encodeURIComponent(m.id)}`} className="text-strong underline-offset-4 hover:underline">{m.hollow.name}</Link><div className="muted num" style={{ fontSize: "var(--step-micro)" }}>{m.owned_by} · {m.id}</div></td>
                        <td className="capitalize">{m.hollow.kind}</td>
                        <td>{m.hollow.tier}</td>
                        <td className="num">{m.hollow.context ? `${Math.round(m.hollow.context / 1000)}K` : "—"}</td>
                        <td className="num">{priceLine(m.hollow.price, m.hollow.unit)}</td>
                        <td className="num muted">{m.hollow.list_price ? <s>{priceLine(m.hollow.list_price, m.hollow.unit)}</s> : "—"}</td>
                        <td className="r num">{s !== null && s > 0 ? <span style={{ color: "var(--ok)" }}>−{s}%</span> : <span className="muted">—</span>}</td>
                        <td>{m.hollow.available ? <Chip tone="ok">online</Chip> : <Chip tone="warn">offline</Chip>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
