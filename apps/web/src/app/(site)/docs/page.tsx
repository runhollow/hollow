import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import { PageHead } from "@/components/site/page-head";
import { InstallButtons } from "@/components/v2/install";

export const metadata = { title: "API reference" };

type Op = { summary?: string; tags?: string[]; requestBody?: { content?: Record<string, { schema?: unknown }> }; parameters?: { name: string; in: string; required?: boolean }[] };

function load() {
  const doc = JSON.parse(readFileSync(join(process.cwd(), "../../docs/openapi.json"), "utf8")) as { info: { title: string; version: string }; paths: Record<string, Record<string, Op>> };
  const groups = new Map<string, { method: string; path: string; op: Op }[]>();
  for (const [path, ops] of Object.entries(doc.paths))
    for (const [method, op] of Object.entries(ops)) {
      const tag = op.tags?.[0] ?? "other";
      if (!groups.has(tag)) groups.set(tag, []);
      groups.get(tag)!.push({ method: method.toUpperCase(), path, op });
    }
  return { info: doc.info, groups: [...groups.entries()] };
}

const SITE = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://runhollow.xyz").replace(/\/+$/, "");

const ORDER = ["auth", "account", "keys", "gateway", "trial", "billing", "verify", "rewards", "media", "sealed", "orgs", "webhooks", "status", "admin"];

export default function Docs() {
  const { info, groups } = load();
  groups.sort((a, b) => (ORDER.indexOf(a[0]) + 99) % 99 - (ORDER.indexOf(b[0]) + 99) % 99);
  return (
    <>
      <PageHead label={`${info.title} · ${info.version}`} lines={["API", "reference"]}>
        Generated from the server&apos;s own <Link className="underline" href="/openapi.json">openapi.json</Link>. Inference endpoints take an API key (<code>Authorization: Bearer vl_…</code>), an x402 payment, or a trial cookie; account endpoints take your session.
      </PageHead>
      <section data-theme="ink" className="pb-[var(--section-y)]">
        <div className="frame grid-12 gap-y-10">
          <nav className="col-span-12 lg:col-span-3 lg:sticky self-start" style={{ top: 96 }} aria-label="Sections">
            <ul className="m-0 p-0 grid gap-1" style={{ listStyle: "none" }}><li><a href="#download" className="pill pill-sm pill-ghost">download</a></li>{groups.map(([g, ops]) => <li key={g}><a href={`#${g}`} className="pill pill-sm pill-ghost">{g} <span className="muted">{ops.length}</span></a></li>)}</ul>
          </nav>
          <div className="col-span-12 lg:col-span-9 grid gap-14">
            <div className="grid gap-4">
              <h2 className="display display-3">Quick start</h2>
              <pre className="code">{`# 1. Sign in with your wallet at /signin, then create a key at /app/keys
# 2. Call any model with the OpenAI shape
curl https://<this host>/v1/chat/completions \\
  -H "authorization: Bearer $HOLLOW_KEY" -H "content-type: application/json" \\
  -d '{"model":"claude-haiku-5.5","messages":[{"role":"user","content":"hi"}],"stream":true}'

# Every response carries x-hollow-call-id, x-hollow-cost-micro and x-hollow-receipt-leaf.
# Streams end with a ": receipt {...}" comment before [DONE].`}</pre>
              <p><Link href="/app/keys" className="pill pill-sm pill-primary">Create an API key</Link></p>
            </div>
            <section id="download" className="grid gap-4" style={{ scrollMarginTop: 96 }}>
              <h2 className="display display-3">Download</h2>
              <p className="muted">Install the chat as an app, or ask from your terminal. Same gateway, same free trial.</p>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="panel grid gap-3 p-5 content-start md:col-span-2">
                  <h3 className="text-strong" style={{ fontWeight: 500 }}>Windows, macOS and Android</h3>
                  <p className="muted" style={{ fontSize: "var(--step-small)" }}>Hollow installs from the browser as an app with its own icon and window, and opens straight into <Link className="underline" href="/chat">the chat</Link>. Where the browser can, the button for your device opens the install dialog; otherwise it shows the steps.</p>
                  <InstallButtons btn="pill pill-sm pill-primary" note="muted" />
                  <p className="muted" style={{ fontSize: "var(--step-small)" }}>iPhone: in Safari, tap Share, then Add to Home Screen.</p>
                </div>
                <div className="panel grid gap-3 p-5 content-start">
                  <h3 className="text-strong" style={{ fontWeight: 500 }}>Terminal (npm)</h3>
                  <pre className="code" style={{ fontSize: "var(--step-micro)", whiteSpace: "pre-wrap", wordBreak: "break-all" }}>{`npm i -g ${SITE}/hollow-ai.tgz
hollow login
hollow "your question"`}</pre>
                  <p className="muted" style={{ fontSize: "var(--step-small)" }}>Needs Node 18 or later. <code>hollow login</code> opens <Link className="underline" href="/app/keys">{SITE.replace(/^https?:\/\//, "")}/app/keys</Link>: make a key there and paste it back. Without a key the free daily trial is used.</p>
                  <p className="flex gap-2 flex-wrap"><a href="/hollow-ai.tgz" download className="pill pill-sm">Download hollow-ai.tgz</a><Link href="/app/keys" className="pill pill-sm pill-primary">Get an API key</Link></p>
                </div>
              </div>
            </section>
            {groups.map(([g, ops]) => (
              <section key={g} id={g} className="grid gap-3" style={{ scrollMarginTop: 96 }}>
                <h2 className="display display-3">{g}</h2>
                <ul className="m-0 p-0 panel" style={{ listStyle: "none" }}>
                  {ops.map(({ method, path, op }, i) => (
                    <li key={method + path} className={`grid gap-2 p-4 ${i ? "rule-t" : ""}`} style={{ gridTemplateColumns: "5.5rem 1fr" }}>
                      <span className="chip justify-self-start" data-tone={method === "GET" ? "ok" : method === "DELETE" ? "bad" : "warn"}>{method}</span>
                      <code className="text-strong break-all">{path}</code>
                      <p className="col-start-2 muted" style={{ fontSize: "var(--step-small)" }}>{op.summary}</p>
                      {op.requestBody?.content?.["application/json"]?.schema ? (
                        <details className="col-start-2"><summary className="cursor-pointer label">Request body</summary><pre className="code mt-2" style={{ fontSize: "var(--step-micro)" }}>{JSON.stringify(op.requestBody.content["application/json"].schema, null, 2)}</pre></details>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
