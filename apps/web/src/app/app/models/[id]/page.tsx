"use client";
// One model: price here vs list price, limits, capabilities, whether a host is up, and how to call it. Public.
import Link from "next/link";
import { use, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { ModelTags, callCost, priceLine, saving } from "@/components/app/models";
import { Copy, ErrorState, Panel, Rows } from "@/components/ui/bits";
import { useModels, useStatus } from "@/lib/queries";
import type { Model } from "@/lib/api/types";

const PATH: Record<Model["hollow"]["kind"], string> = { chat: "/v1/chat/completions", embedding: "/v1/embeddings", image: "/v1/media/generations", video: "/v1/media/generations", audio: "/v1/media/generations" };

function sample(m: Model, lang: string) {
  const body = m.hollow.kind === "chat" ? { model: m.id, messages: [{ role: "user", content: "hello" }], max_tokens: 256 }
    : m.hollow.kind === "embedding" ? { model: m.id, input: "A sentence to embed." } : { model: m.id, prompt: "A lighthouse at dusk" };
  if (lang === "curl") return `curl $HOLLOW_URL${PATH[m.hollow.kind]} \\\n  -H "authorization: Bearer $HOLLOW_KEY" -H "content-type: application/json" \\\n  -d '${JSON.stringify(body)}'`;
  if (lang === "python" && m.hollow.kind === "chat") return `from openai import OpenAI\nclient = OpenAI(base_url=f"{HOLLOW_URL}/v1", api_key=HOLLOW_KEY)\nr = client.chat.completions.create(model="${m.id}", max_tokens=256,\n  messages=[{"role": "user", "content": "hello"}])\nprint(r.choices[0].message.content)`;
  return `const r = await fetch(\`\${HOLLOW_URL}${PATH[m.hollow.kind]}\`, {\n  method: "POST",\n  headers: { authorization: \`Bearer \${HOLLOW_KEY}\`, "content-type": "application/json" },\n  body: JSON.stringify(${JSON.stringify(body, null, 2).replace(/\n/g, "\n  ")}),\n});\nconsole.log(await r.json());`;
}

const usd = (n: number) => (n === 0 ? "$0.00" : n < 0.01 ? `$${n.toFixed(6).replace(/0+$/, "")}` : `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const UNITS: Record<string, string> = { image: "Images per call", video: "Seconds per call", audio: "Tracks per call" };

function Workload({ m }: { m: Model }) {
  const tokens = m.hollow.kind === "chat" || m.hollow.kind === "embedding";
  const [tin, setTin] = useState(1500);
  const [tout, setTout] = useState(m.hollow.kind === "chat" ? 500 : 0);
  const [units, setUnits] = useState(1);
  const [perDay, setPerDay] = useState(100);
  const here = callCost(m.hollow.price, tin, tout, units) ?? 0;
  const list = callCost(m.hollow.list_price, tin, tout, units);
  const num = (v: number, set: (n: number) => void, label: string, id: string) => (
    <label className="field" htmlFor={id}><span className="field-label">{label}</span><input id={id} className="input num" type="number" min={0} value={v} onChange={(e) => set(Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></label>
  );
  return (
    <Panel title="What a workload costs" aside={<span className="muted" style={{ fontSize: "var(--step-micro)" }}>at {priceLine(m.hollow.price, m.hollow.unit)}</span>}>
      <div className={`grid gap-3 ${m.hollow.kind === "chat" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        {tokens ? <>{num(tin, setTin, "Tokens in", "w-in")}{m.hollow.kind === "chat" && num(tout, setTout, "Tokens out", "w-out")}</> : num(units, setUnits, UNITS[m.hollow.kind] ?? "Units per call", "w-units")}
        {num(perDay, setPerDay, "Calls a day", "w-day")}
      </div>
      <div className="overflow-x-auto mt-4">
        <table className="table" style={{ minWidth: 380 }}>
          <thead><tr><th /><th className="r">Here</th>{list != null && <><th className="r">At list</th><th className="r">You save</th></>}</tr></thead>
          <tbody>{([["Per call", 1], ["Per day", perDay], ["30 days", perDay * 30]] as const).map(([k, x]) => (
            <tr key={k}><td className="muted">{k}</td><td className="r num text-strong">{usd(here * x)}</td>
              {list != null && <><td className="r num muted"><s>{usd(list * x)}</s></td><td className="r num" style={{ color: list > here ? "var(--ok)" : undefined }}>{usd(Math.max(0, (list - here) * x))}</td></>}</tr>
          ))}</tbody>
        </table>
      </div>
      <p className="muted mt-3" style={{ fontSize: "var(--step-micro)" }}>An estimate from the posted price, before any staking discount. Each real call is billed from its own token count and carries a receipt.</p>
    </Panel>
  );
}

export default function ModelPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent(use(params).id);
  const models = useModels();
  const status = useStatus();
  const [lang, setLang] = useState("curl");
  if (models.isPending) return <Rows n={5} h={56} />;
  if (models.error) return <ErrorState error={models.error} retry={() => models.refetch()} />;
  const m = models.data.data.find((x) => x.id === id);
  if (!m) return (
    <div className="grid gap-4">
      <PageTitle title="Model not found">No model with the id <code>{id}</code> is listed here.</PageTitle>
      <Link href="/app/models" className="pill justify-self-start">All models <span className="arrow">→</span></Link>
    </div>
  );
  const s = saving(m);
  const hosts = status.data?.models.find((x) => x.id === m.id)?.hosts ?? [];
  const canTry = m.hollow.tier === "anonymized"; // the playground runs chat, embeddings and media
  const rows: [string, React.ReactNode][] = [
    ["Kind", <span key="k" className="capitalize">{m.hollow.kind}</span>],
    ["Tier", m.hollow.tier === "sealed" ? "Sealed: the prompt is encrypted to the enclave, not even Hollow can read it" : "Anonymized: your identity is stripped before the host sees the prompt"],
    ["Provider", m.owned_by],
    ["Endpoint", <code key="e">POST {PATH[m.hollow.kind]}</code>],
    ["Model ID", <span key="i" className="inline-flex items-center gap-2"><code>{m.id}</code><Copy text={m.id} /></span>],
    ["Context window", m.hollow.context ? `${m.hollow.context.toLocaleString()} tokens` : "—"],
    ["Vision", m.hollow.vision ? "Yes" : "No"],
    ["Tool calls", m.hollow.tools ? "Yes" : "No"],
    ["Free trial", m.hollow.free_trial ? "Yes, runs without a wallet" : "No, needs a balance"],
    ["Price version", <span key="v" className="num">v{m.hollow.price_version}</span>],
  ];

  return (
    <>
      <nav aria-label="Breadcrumb" className="muted" style={{ fontSize: "var(--step-micro)" }}><Link href="/app/models" className="hover:underline">Models</Link> / <span className="num">{m.id}</span></nav>
      <PageTitle title={m.hollow.name} aside={<div className="flex flex-wrap items-center gap-2"><Copy text={m.id} label="Copy model ID" />{m.hollow.tier === "sealed" ? <Link href="/app/sealed" className="pill pill-primary">Try it sealed <span className="arrow">→</span></Link> : canTry && m.hollow.available ? <Link href={`/app/playground?model=${encodeURIComponent(m.id)}`} className="pill pill-primary">Try in the playground <span className="arrow">→</span></Link> : null}</div>}>
        <span className="num">{m.id}</span> · {m.owned_by}
      </PageTitle>
      <ModelTags m={m} />
      <p className="muted" style={{ fontSize: "var(--step-small)", maxWidth: "70ch" }}>{m.hollow.tier === "sealed" ? "Your prompt is encrypted in your browser to an attested enclave. Hollow carries ciphertext it cannot read, and the host runs it inside the enclave." : "Hollow strips your wallet, IP and device before the call, so the host sees the prompt and never who sent it. Hollow keeps no prompts or replies."}</p>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="panel panel-b grid gap-2" style={{ padding: 20 }}>
          <p className="label" style={{ color: "var(--fg-muted)" }}>Price here</p>
          <p className="text-strong num" style={{ fontSize: "var(--step-body)" }}>{priceLine(m.hollow.price, m.hollow.unit)}</p>
          <p className="muted" style={{ fontSize: "var(--step-micro)" }}>{m.hollow.price.per_unit !== undefined ? `per ${m.hollow.unit ?? "unit"}` : "per million tokens"}</p>
        </div>
        <div className="panel panel-b grid gap-2" style={{ padding: 20 }}>
          <p className="label" style={{ color: "var(--fg-muted)" }}>List price</p>
          <p className="num" style={{ fontSize: "var(--step-body)" }}>{priceLine(m.hollow.list_price, m.hollow.unit)}</p>
          <p className="muted" style={{ fontSize: "var(--step-micro)" }}>{m.hollow.list_source ? `Source: ${m.hollow.list_source}` : "No list price on file"}{s !== null && s > 0 ? <> · <span style={{ color: "var(--accent-text)" }}>{s}% less here</span></> : null}</p>
        </div>
        <div className="panel panel-b grid gap-2" style={{ padding: 20 }}>
          <p className="label" style={{ color: "var(--fg-muted)" }}>Availability</p>
          <p className="text-strong" style={{ fontSize: "var(--step-body)", color: m.hollow.available ? "var(--ok)" : "var(--warn)" }}>{m.hollow.available ? "Online" : "Offline"}</p>
          <p className="muted" style={{ fontSize: "var(--step-micro)" }}>{hosts.length ? `${hosts.filter((h) => h.configured && !h.circuit_open).length} of ${hosts.length} hosts ready` : m.hollow.available ? "Served by the gateway" : "No host is configured for it on this gateway"}</p>
        </div>
      </div>

      <Workload m={m} />

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Panel title="Details" pad={false}>
          <dl className="grid">
            {rows.map(([k, v]) => <div key={k} className="grid grid-cols-[140px_minmax(0,1fr)] gap-4 rule-b" style={{ padding: "0.75rem 1.1rem", fontSize: "var(--step-small)" }}><dt className="muted">{k}</dt><dd className="text-strong">{v}</dd></div>)}
          </dl>
        </Panel>
        <Panel title="Call it" aside={<select aria-label="Language" className="select" style={{ minHeight: 30, width: "auto", padding: "0.2rem 0.4rem" }} value={lang} onChange={(e) => setLang(e.target.value)}><option value="curl">curl</option><option value="js">JavaScript</option>{m.hollow.kind === "chat" && <option value="python">Python</option>}</select>}>
          <div className="relative"><pre className="code" style={{ fontSize: "var(--step-micro)" }}>{sample(m, lang)}</pre><div className="absolute right-2 top-2"><Copy text={sample(m, lang)} /></div></div>
          <p className="muted mt-3" style={{ fontSize: "var(--step-micro)" }}>Needs an API key from <Link href="/app/keys" className="underline">API keys</Link>. The response carries a <code>hollow</code> receipt you can check on the <Link href="/app/proof" className="underline">proof explorer</Link>.</p>
        </Panel>
      </div>
    </>
  );
}
