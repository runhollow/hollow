"use client";
// Sealed: the prompt is encrypted in this browser to a key that lives inside an attested enclave, Hollow relays
// ciphertext it cannot read, and billing uses usage numbers the enclave signs. The attestation is public, so a
// guest can verify the enclave here, and send on the free trial when the operator lists the sealed model as
// free; otherwise sending bills a balance and needs an account. Uses @hollow/sdk end to end, against the trust list built into this page
// (NEXT_PUBLIC_TEE_*), never the one the gateway suggests.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Hollow, verifyAttestation } from "@hollow/sdk";
import { PageTitle } from "@/components/app/shell";
import { priceLine } from "@/components/app/models";
import { Chip, Copy, Money, Panel, short } from "@/components/ui/bits";
import { toastError } from "@/components/ui/toast";
import { SignInDialog } from "@/components/wallet";
import { get, headers } from "@/lib/api/client";
import type { AttestationResponse, CallReceipt } from "@/lib/api/types";
import { TEE_TRUST } from "@/lib/chains";
import { useInvalidate, useMe, useModels } from "@/lib/queries";
import { useGuestTrial } from "@/lib/trial";
import { pickModel } from "@/lib/pick";

type Check = { name: string; ok: boolean; note?: string };
type Line = { role: "user" | "assistant"; content: string; receipt?: CallReceipt; usage?: { prompt_tokens: number; completion_tokens: number } };
type Wire = { sent?: { epk: string; iv: string; ct: string }; got?: { ct: string; usage: { prompt_tokens: number; completion_tokens: number }; signature: string } };

const clip = (s: string, n = 72) => (s.length > n ? `${s.slice(0, n)}…` : s);

const HOW = [
  ["01", "Attested hardware", "The enclave hands over a report signed by its hardware vendor: which image is loaded (the measurement) and which key it signs with. Your browser checks it against its own allow-list before anything is sent."],
  ["02", "Encrypted end to end", "The prompt is sealed to the enclave's X25519 key with a one-time key from this tab. Hollow relays the ciphertext; the reply comes back sealed to that one-time key, so only this tab can open it."],
  ["03", "Billing you can check", "The enclave signs the token counts over the exact reply it sent. Hollow bills from those numbers and refuses usage the attested key did not sign, so nothing is charged on our word alone."],
] as const;

export default function Sealed() {
  const models = useModels();
  const me = useMe();
  const inv = useInvalidate();
  const guest = !me.isPending && !me.data;
  const trial = useGuestTrial();
  const sealed = useMemo(() => (models.data?.data ?? []).filter((m) => m.hollow.tier === "sealed"), [models.data]);
  const [model, setModel] = useState("");
  // start on a listed sealed model; never one the catalog does not have
  useEffect(() => { if (!sealed.some((x) => x.id === model)) setModel(pickModel(sealed)?.id ?? ""); }, [sealed, model]);
  const m = sealed.find((x) => x.id === model);
  const [att, setAtt] = useState<AttestationResponse | null>(null);
  const [attErr, setAttErr] = useState<string | null>(null);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [wire, setWire] = useState<Wire>({});
  const [signIn, setSignIn] = useState(false);
  const [lang, setLang] = useState<"js" | "curl">("js");
  const isMock = att?.attestation.providerId.startsWith("mock");
  const verified = !!checks && checks.every((c) => c.ok);
  // a guest is locked out only of sealed models that are not on the free trial, or once today's prompts are used
  const outOfFree = guest && !!trial.status?.started && trial.status.chat_left <= 0;
  const locked = guest && (!m?.hollow.free_trial || outOfFree);
  const spent = lines.reduce((a, l) => a + BigInt(l.receipt?.cost_micro ?? 0), 0n);

  const client = useMemo(() => new Hollow({
    baseUrl: typeof window === "undefined" ? "" : window.location.origin,
    // record both directions of the wire so the page can show what the gateway relayed
    fetch: async (input, init) => {
      const isChat = String(input).includes("/sealed/chat");
      if (isChat && typeof init?.body === "string") { const b = JSON.parse(init.body); setWire({ sent: b.sealed }); }
      const r = await fetch(input, { ...init, credentials: "same-origin", headers: { ...(init?.headers as Record<string, string>), ...headers() } });
      if (isChat && r.ok) r.clone().json().then((j) => setWire((w) => ({ ...w, got: { ct: j.sealed.ct, usage: j.usage, signature: j.usage_signature } }))).catch(() => {});
      return r;
    },
  }), []);

  const attest = useCallback(async (id: string) => {
    setChecks(null); setAttErr(null); setChecking(true);
    try {
      const a = await get<AttestationResponse>(`/v1/sealed/attestation?model=${encodeURIComponent(id)}`);
      setAtt(a);
      const age = Math.floor(Date.now() / 1000) - a.attestation.issuedAt;
      const problem = TEE_TRUST.vendors.length ? await verifyAttestation(a.attestation, TEE_TRUST) : "this page's trust list is empty";
      setChecks([
        { name: "Signed by a hardware vendor you trust", ok: TEE_TRUST.vendors.length > 0 && !problem?.includes("vendor"), note: `${TEE_TRUST.vendors.length} vendor key${TEE_TRUST.vendors.length === 1 ? "" : "s"} in this page's trust list` },
        { name: "Enclave image is on the allow-list", ok: TEE_TRUST.measurements.length > 0 && !problem?.includes("measurement"), note: `measurement ${short(a.attestation.measurement, 10, 8)}` },
        { name: "Report is fresh", ok: age <= 86400, note: `issued ${age < 120 ? `${age} seconds` : `${Math.round(age / 60)} minutes`} ago` },
      ]);
    } catch (e) { setAtt(null); setAttErr(e instanceof Error ? e.message : String(e)); } finally { setChecking(false); }
  }, []);
  // the attestation is public: check it as soon as the page opens, and again when the model changes
  useEffect(() => { attest(model); }, [model, attest]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (locked) { setSignIn(true); return; }
    if (!text.trim() || !verified || busy) return;
    if (guest) { try { await trial.ensure(); } catch (x) { toastError(x); return; } }
    const hist = [...lines.map(({ role, content }) => ({ role, content })), { role: "user" as const, content: text.trim() }];
    setLines([...lines, { role: "user", content: text.trim() }]);
    setText(""); setBusy(true);
    try {
      const r = await client.sealedChat(model, hist, TEE_TRUST, 512);
      setLines((l) => [...l, { role: "assistant", content: String(r.message.content), receipt: r.receipt as CallReceipt, usage: r.usage }]);
      await inv(guest ? "trial" : "balance", "activity");
    } catch (x) { toastError(x); setLines((l) => l.slice(0, -1)); setText(hist.at(-1)!.content); } finally { setBusy(false); }
  }

  const facts: [string, React.ReactNode, boolean?][] = [
    ["Prompt readable by Hollow", "Never: ciphertext only"],
    ["Prompt or reply stored", "Never"],
    ["Enclave report", checking ? "Checking…" : verified ? "Verified in this browser" : checks ? "Failed a check" : attErr ? "Not available" : "—", verified],
    ["Token counts", "Signed by the enclave"],
    ["Sealed models online", models.data ? `${sealed.filter((x) => x.hollow.available).length} of ${sealed.length}` : "…"],
  ];

  const sample = lang === "js"
    ? `import { Hollow } from "@hollow/sdk";\n\nconst client = new Hollow({ baseUrl: HOLLOW_URL, apiKey: HOLLOW_KEY });\n// your own allow-list: never take it from the gateway\nconst trust = { vendors: [VENDOR_KEY], measurements: [IMAGE_MEASUREMENT] };\n\nconst r = await client.sealedChat("${model}",\n  [{ role: "user", content: "hello" }], trust);\nconsole.log(r.message.content, r.receipt.leaf);`
    : `# 1. fetch the report, verify it yourself, then seal to attestation.enclavePublicKey\ncurl "$HOLLOW_URL/v1/sealed/attestation?model=${model}"\n\n# 2. send only ciphertext\ncurl $HOLLOW_URL/v1/sealed/chat/completions \\\n  -H "authorization: Bearer $HOLLOW_KEY" -H "content-type: application/json" \\\n  -d '{"model":"${model}","sealed":{"epk":"…","iv":"…","ct":"…"},"max_tokens":512}'`;

  return (
    <>
      <PageTitle title="Sealed" aside={<div className="flex items-center gap-2">{!guest && spent > 0n && <span className="chip">session cost <Money v={spent} /></span>}<span className="chip" data-tone={verified ? "ok" : checks ? "bad" : "warn"}><span className="dot" aria-hidden />{verified ? "enclave verified" : checks ? "not verified" : "checking"}</span></div>}>
        Anonymized hides who you are. Sealed also hides what you said: the model runs inside an attested enclave, your browser encrypts to it, and Hollow only ever relays ciphertext.
      </PageTitle>

      {isMock && (
        <div role="alert" className="panel panel-b flex flex-wrap items-baseline gap-x-3 gap-y-1" style={{ borderColor: "var(--warn)", fontSize: "var(--step-small)" }}>
          <b style={{ color: "var(--warn)" }}>Development enclave.</b>
          <span className="muted">This is the bundled mock TEE with a fixed test vendor key. It proves the protocol, not the hardware. Do not send real secrets to it.</span>
        </div>
      )}

      {/* the three parties and what each one can read */}
      <ol className="sl-flow" aria-label="Who sees what">
        <li data-on="true"><p className="label">Your browser</p><b>Reads everything</b><span>Verifies the report, seals the prompt, opens the reply</span></li>
        <li aria-hidden className="sl-arrow" data-on={!!wire.sent || undefined}><span>{wire.sent ? clip(wire.sent.ct, 18) : "ciphertext"}</span></li>
        <li><p className="label">Hollow gateway</p><b>Reads no words</b><span>Relays ciphertext, holds and settles the price, writes the receipt</span></li>
        <li aria-hidden className="sl-arrow" data-on={!!wire.sent || undefined}><span>{wire.got ? clip(wire.got.ct, 18) : "ciphertext"}</span></li>
        <li data-on={verified || undefined}><p className="label">Enclave</p><b>Reads it, sealed</b><span>Decrypts inside the enclave, runs the model, signs the token counts</span></li>
      </ol>

      <div className="grid gap-3 lg:grid-cols-12 items-start">
        <section className="panel grid lg:col-span-8" style={{ gridTemplateRows: "auto 1fr auto", minHeight: 460 }} aria-label="Sealed conversation">
          <div className="panel-h flex-wrap">
            <label className="flex items-center gap-2 min-w-0" style={{ fontSize: "var(--step-micro)" }}>
              <span className="label shrink-0" style={{ color: "var(--fg-muted)" }}>Model</span>
              <select className="select" style={{ minHeight: 34, width: "auto", minWidth: 0 }} value={model} onChange={(e) => { setModel(e.target.value); setLines([]); setWire({}); }}>
                {!sealed.length && <option value="">No sealed model on this deployment</option>}
                {sealed.map((x) => <option key={x.id} value={x.id}>{x.hollow.name}{x.hollow.available ? "" : " (offline)"}</option>)}
              </select>
            </label>
            {m && <span className="muted num" style={{ fontSize: "var(--step-micro)" }}>{priceLine(m.hollow.price, m.hollow.unit)} /1M</span>}
          </div>
          <ol className="m-0 p-0 overflow-auto" style={{ listStyle: "none", maxHeight: "52vh" }} aria-live="polite">
            {lines.length === 0 && (
              <li className="p-6 grid gap-2 content-center" style={{ minHeight: 260 }}>
                <p className="text-strong" style={{ fontSize: "var(--step-body)" }}>{verified ? "The enclave checks out. Say something only it should read." : checks ? "Sending stays locked: the enclave failed a check." : "Checking the enclave before you can send…"}</p>
                <p className="muted" style={{ fontSize: "var(--step-small)", maxWidth: "56ch" }}>Messages are sealed in this tab and replies are opened in this tab. Nothing here is saved; close the tab and the conversation is gone.</p>
              </li>
            )}
            {lines.map((l, i) => (
              <li key={i} className={`p-5 grid gap-2 ${i ? "rule-t" : ""}`}>
                <p className="label" style={{ color: l.role === "user" ? "var(--fg-muted)" : "var(--accent-text)" }}>{l.role === "user" ? "You" : "Enclave"}</p>
                <p className="whitespace-pre-wrap text-strong">{l.content}</p>
                {l.receipt && (
                  <div className="flex flex-wrap items-center gap-2" style={{ fontSize: "var(--step-micro)" }}>
                    <Chip tone="ok">usage signed by the enclave</Chip>
                    <Chip>{l.usage?.prompt_tokens} in · {l.usage?.completion_tokens} out</Chip>
                    {guest ? <Chip>free trial</Chip> : <Chip>cost <Money v={l.receipt.cost_micro} /></Chip>}
                    {!guest && l.receipt.call_id && <Link className="pill pill-sm" href={`/app/logs?call=${l.receipt.call_id}`}>Receipt →</Link>}
                  </div>
                )}
              </li>
            ))}
          </ol>
          <form className="rule-t p-3 grid gap-2" onSubmit={send}>
            {guest && <p className="muted" style={{ fontSize: "var(--step-micro)" }}>{locked ? (outOfFree ? "That's today's free prompts. They come back at midnight UTC, or sign in with a wallet to keep going." : "This sealed model bills a balance, so it needs a wallet.") : `Free, no wallet${trial.status?.started ? ` · ${trial.status.chat_left} left today` : ""}. Your browser solves a small puzzle once to start the trial.`}</p>}
            <div className="flex gap-2">
              <label htmlFor="sl-msg" className="sr-only">Message</label>
              <input id="sl-msg" className="input" disabled={!verified || locked} placeholder={locked ? "Sign in to send sealed" : verified ? "Message, sealed before it leaves this tab" : "Locked until the enclave is verified"} value={text} onChange={(e) => setText(e.target.value)} />
              {locked ? <button type="button" className="pill pill-primary" onClick={() => setSignIn(true)}>Sign in</button>
                : <button className="pill pill-primary" disabled={!verified || busy || !text.trim() || !!trial.pow}>{busy ? "Sealing…" : trial.pow ? "Preparing…" : "Send sealed"}</button>}
            </div>
          </form>
        </section>

        <div className="grid gap-3 lg:col-span-4">
          <Panel title="Right now" pad={false}>
            <dl className="m-0">
              {facts.map(([k, v, ok]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 rule-b" style={{ padding: "0.7rem 1.1rem", fontSize: "var(--step-small)" }}>
                  <dt className="muted">{k}</dt><dd className="text-strong text-right" style={ok ? { color: "var(--ok)" } : undefined}>{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Panel title="Verify the enclave" aside={<button className="pill pill-sm" onClick={() => attest(model)} disabled={checking}>{checking ? "Checking…" : "Check again"}</button>}>
            {attErr ? <p role="alert" style={{ color: "var(--bad)", fontSize: "var(--step-small)" }}>{attErr}</p> : !checks ? <p className="muted" style={{ fontSize: "var(--step-small)" }}>Fetching the report…</p> : (
              <ol className="m-0 p-0 grid" style={{ listStyle: "none" }}>
                {checks.map((c, i) => (
                  <li key={c.name} className={`grid gap-1 ${i ? "rule-t pt-3 mt-3" : ""}`} style={{ fontSize: "var(--step-small)" }}>
                    <span className="flex items-center gap-2 text-strong"><Chip tone={c.ok ? "ok" : "bad"}>{c.ok ? "pass" : "fail"}</Chip>{c.name}</span>
                    {c.note && <span className="muted break-all num" style={{ fontSize: "var(--step-micro)" }}>{c.note}</span>}
                  </li>
                ))}
              </ol>
            )}
            {att && (
              <details className="mt-4">
                <summary className="label cursor-pointer" style={{ color: "var(--fg-muted)" }}>Raw report</summary>
                <div className="relative mt-2"><pre className="code" style={{ fontSize: "var(--step-micro)", maxHeight: 220 }}>{JSON.stringify(att.attestation, null, 2)}</pre><div className="absolute right-2 top-2"><Copy text={JSON.stringify(att.attestation, null, 2)} /></div></div>
              </details>
            )}
          </Panel>
        </div>
      </div>

      <Panel title="What the gateway saw" aside={<span className="muted" style={{ fontSize: "var(--step-micro)" }}>the last sealed call, as Hollow relayed it</span>}>
        {!wire.sent ? <p className="muted" style={{ fontSize: "var(--step-small)" }}>Send a sealed message and the exact bytes Hollow relayed show up here. There is no plaintext to show, because Hollow never had any.</p> : (
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2 content-start min-w-0">
              <p className="label" style={{ color: "var(--fg-muted)" }}>In: your sealed prompt</p>
              <pre className="code break-all whitespace-pre-wrap" style={{ fontSize: "var(--step-micro)", maxHeight: 180 }}>{`epk ${wire.sent.epk}\niv  ${wire.sent.iv}\nct  ${clip(wire.sent.ct, 600)}`}</pre>
            </div>
            <div className="grid gap-2 content-start min-w-0">
              <p className="label" style={{ color: "var(--fg-muted)" }}>Out: the sealed reply, and the only numbers Hollow reads</p>
              {wire.got ? <pre className="code break-all whitespace-pre-wrap" style={{ fontSize: "var(--step-micro)", maxHeight: 180 }}>{`ct        ${clip(wire.got.ct, 400)}\nusage     ${wire.got.usage.prompt_tokens} in · ${wire.got.usage.completion_tokens} out\nsignature ${clip(wire.got.signature, 60)}`}</pre> : <p className="muted" style={{ fontSize: "var(--step-small)" }}>Waiting for the enclave…</p>}
            </div>
          </div>
        )}
      </Panel>

      <div className="grid gap-3 md:grid-cols-3">
        {HOW.map(([n, t, d]) => (
          <div key={n} className="panel panel-b grid gap-3 content-start" style={{ padding: 20 }}>
            <p className="label num" style={{ color: "var(--accent-text)" }}>{n}</p>
            <h2 className="text-strong" style={{ fontSize: "var(--step-body)", fontWeight: 500 }}>{t}</h2>
            <p className="muted" style={{ fontSize: "var(--step-small)" }}>{d}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-12 items-start">
        <Panel title="Sealed models" className="lg:col-span-5" pad={false}>
          {sealed.length === 0 ? <p className="panel-b muted">No sealed model is listed on this gateway.</p> : (
            <ul className="m-0 p-0" style={{ listStyle: "none" }}>
              {sealed.map((x) => (
                <li key={x.id} className="rule-b">
                  <Link href={`/app/models/${encodeURIComponent(x.id)}`} className="flex items-center justify-between gap-4 hover:bg-[var(--ink-850)]" style={{ padding: "0.8rem 1.1rem" }}>
                    <span className="grid min-w-0"><span className="text-strong truncate">{x.hollow.name}</span><span className="muted num truncate" style={{ fontSize: "var(--step-micro)" }}>{priceLine(x.hollow.price, x.hollow.unit)} /1M</span></span>
                    {x.hollow.available ? <Chip tone="ok">online</Chip> : <Chip tone="warn">offline</Chip>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="From your code" className="lg:col-span-7" aside={<select aria-label="Language" className="select" style={{ minHeight: 30, width: "auto", padding: "0.2rem 0.4rem" }} value={lang} onChange={(e) => setLang(e.target.value as "js" | "curl")}><option value="js">@hollow/sdk</option><option value="curl">curl</option></select>}>
          <div className="relative"><pre className="code" style={{ fontSize: "var(--step-micro)" }}>{sample}</pre><div className="absolute right-2 top-2"><Copy text={sample} /></div></div>
          <p className="muted mt-3" style={{ fontSize: "var(--step-micro)" }}>The SDK refuses to send if the report fails your allow-list, and refuses the reply if the token counts were not signed by the attested key.</p>
        </Panel>
      </div>

      <SignInDialog open={signIn} onOpenChange={setSignIn} />
    </>
  );
}
