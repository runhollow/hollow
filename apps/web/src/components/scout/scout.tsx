"use client";
// Hollow landing page. Black, in one column of rows split by dashed rules, each with a vertical label down its left
// edge; pixel type for the headline and the numbers, and a glowing grid behind the hero (pulses of light
// running into the Hollow mark: requests going through one gateway). Every number on the page comes from the Hollow
// API (/v1/models, /status, /api/trial/status, /api/epochs, /v1/outgoing); there are no reviews, ratings, customer
// logos or invented figures.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BetaTag, Mark } from "@/components/brand";
import { SocialIcons, SocialLinks } from "@/components/social";
import { betaFeature } from "@/lib/beta";
import { post } from "@/lib/api/client";
import type { Model, Outgoing, Status } from "@/lib/api/types";
import { CHAINS, chainCfg } from "@/lib/chains";
import { useEpochs, useModels, useSite, useStatus, useTrialStatus } from "@/lib/queries";
import { Ask } from "./ask";
import { GlowGrid } from "./glow";

const css = (v: Record<string, string | number>) => v as CSSProperties;
const motionOK = () => typeof window !== "undefined" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
const int = (s?: string | number) => (s == null ? "—" : Number(s).toLocaleString("en-US"));
const usd = (v?: number | null) => (v == null ? "—" : v < 1 ? `$${v.toFixed(2)}` : `$${v % 1 ? v.toFixed(2) : v}`);

/** Adds .in to every .sc-rv element once it scrolls into view. */
function useReveal() {
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".sc .sc-rv:not(.in)")];
    if (!motionOK()) { els.forEach((e) => e.classList.add("in")); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  });
}

// ---------- derived state shared by several sections ----------
type Tone = "live" | "preview" | "planned";
/** Public mainnets the contracts can be deployed to. Any other id (Hardhat, a testnet) counts as a test chain. */
const MAINNETS = new Set([1, 10, 137, 8453, 42161]);
function useFacts() {
  const models = useModels();
  const status = useStatus();
  const trial = useTrialStatus();
  const epochs = useEpochs();
  return useMemo(() => {
    const all = (models.data?.data ?? []).filter((m) => !m.id.startsWith("hollow-"));
    const chat = all.filter((m) => m.hollow.kind === "chat" && m.hollow.tier === "anonymized");
    const st: Status | undefined = status.data;
    const chain = st?.chains[0];
    const chainId = chain?.chain_id ?? CHAINS[0]?.id;
    const testChain = chainId === undefined || !MAINNETS.has(chainId);
    const noChain = chainId === undefined; // no chain connected at all: no deposits, no contracts
    const hosts = [...new Set((st?.models ?? []).flatMap((m) => m.hosts.filter((h) => h.configured && !/^mock/.test(h.adapter)).map((h) => h.adapter)))];
    const of = (k: Model["hollow"]["kind"]) => all.filter((m) => m.hollow.kind === k);
    const avail = (ms: Model[]) => ms.filter((m) => m.hollow.available).length;
    const sealedModels = (models.data?.data ?? []).filter((m) => m.hollow.tier === "sealed");
    const devBuild = !st || st.build === "dev";
    const anchored = (epochs.data?.data ?? []).find((e) => e.anchor_tx);
    const makers = [...new Set(chat.filter((m) => m.hollow.available).map((m) => m.owned_by))];
    const pay = st?.x402;
    return {
      loading: models.isPending || status.isPending,
      all, chat, hosts, chain, chainId, testChain, noChain, trial: trial.data,
      free: chat.filter((m) => m.hollow.free_trial),
      cheap: [...chat].filter((m) => m.hollow.free_trial && m.hollow.available).sort((a, b) => (a.hollow.price.output_per_1m ?? 0) - (b.hollow.price.output_per_1m ?? 0))[0],
      online: avail(chat),
      images: of("image"), video: [...of("video"), ...of("audio")],
      sealed: sealedModels, devBuild, epoch: st?.last_epoch ?? null, anchored, makers, pay,
      tone: {
        chat: (avail(chat) ? "live" : "planned") as Tone,
        trial: (trial.data?.enabled ? "live" : "planned") as Tone,
        sealed: (sealedModels.some((m) => m.hollow.available) ? (devBuild ? "preview" : "live") : "planned") as Tone,
        image: (avail(of("image")) ? "live" : "planned") as Tone,
        video: (avail([...of("video"), ...of("audio")]) ? "live" : "planned") as Tone,
        pay: (pay?.enabled ? "live" : "preview") as Tone,
        anchor: (anchored ? "live" : "preview") as Tone,
        mainnet: (testChain ? "planned" : "live") as Tone,
      },
    };
  }, [models.data, models.isPending, status.data, status.isPending, trial.data, epochs.data]);
}
type Facts = ReturnType<typeof useFacts>;

// ---------- small parts ----------
const Arrow = () => <svg viewBox="0 0 12 12" className="sc-arr" aria-hidden><path d="M3 9 9 3M4.5 3H9v4.5" /></svg>;
/** A section as one row: a vertical label down the left edge, the content to its right, a dashed rule above. */
function Row({ id, label, className = "", children }: { id?: string; label: string; className?: string; children: ReactNode }) {
  return (
    <section className={`sc-row ${className}`} id={id}>
      <p className="sc-side" aria-hidden>{label}</p>
      <div className="sc-row-c">{children}</div>
    </section>
  );
}
function H2({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="sc-head sc-rv">
      <h2 className="sc-h2">{children}</h2>
      {sub && <p className="sc-sub">{sub}</p>}
    </div>
  );
}
function Dot({ tone }: { tone: Tone }) {
  return <span className="sc-dot" data-tone={tone}><i />{tone === "live" ? "Live" : tone === "preview" ? "Preview" : "Not yet"}</span>;
}
const IcoBox = () => <svg viewBox="0 0 24 24"><path d="M12 3 4 7.5v9L12 21l8-4.5v-9z" /><path d="M4 7.5 12 12l8-4.5M12 12v9" /></svg>;
const IcoLayers = () => <svg viewBox="0 0 24 24"><circle cx="8" cy="9" r="4" /><circle cx="16" cy="9" r="4" /><circle cx="12" cy="16" r="4" /></svg>;
const IcoCode = () => <svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="2" /><path d="m10 9-3 3 3 3M14 9l3 3-3 3" /></svg>;
const IcoInfo = () => <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.5" /></svg>;

// ---------- nav ----------
/** base: "" on the landing itself (in-page anchors), "/" on other pages so the anchors lead back to the landing. */
function Nav({ base = "" }: { base?: string }) {
  return (
    <header className="sc-nav">
      <div className="sc-nav-in">
        <Link href="/" className="sc-brand" aria-label="Hollow home"><Mark size={22} /><span>Hollow</span></Link>
        <nav className="sc-links" aria-label="Sections">
          <a href={`${base}#models`}>Models</a><a href={`${base}#how`}>How it works</a><a href={`${base}#status`}>Status</a><a href={`${base}#get`}>Download</a><Link href="/docs">Docs</Link>
        </nav>
        <div className="sc-nav-r">
          <SocialIcons className="sc-social" />
          <Link href="/chat" className="sc-btn sc-btn-line">Start chat <Arrow /></Link>
        </div>
      </div>
    </header>
  );
}

// ---------- hero ----------
function Hero({ f }: { f: Facts }) {
  // the CA is whatever the operator set in /admin ("Coming soon" until then); plain text, since the token lives on
  // Elysium and CHAINS[0] is the deposit chain, whose explorer would be the wrong one
  const site = useSite().data;
  const ca = site?.ca ?? null;
  const [copied, setCopied] = useState(false);
  const mark = useRef<HTMLSpanElement>(null);
  return (
    <section className="sc-hero" aria-labelledby="sc-h1">
      <GlowGrid target={mark} className="sc-glow" />
      <div className="sc-hero-c">
        <span ref={mark} className="sc-hero-mark sc-up"><Mark size={46} /></span>
        <p className="sc-hero-beta sc-up" style={css({ "--d": "40ms" })}><i />{f.noChain ? "Public beta · every model free on the daily trial" : "Public beta"}</p>
        <h1 id="sc-h1" className="sc-h1">
          <span className="sc-up" style={css({ "--d": "60ms" })}>Ask any model.</span>
          <span className="sc-up sc-h1-b" style={css({ "--d": "140ms" })}>Stay nameless.</span>
        </h1>
        <p className="sc-lede sc-up" style={css({ "--d": "220ms" })}>One private door to {f.makers.length ? `${f.chat.length} models from ${f.makers.slice(0, 3).join(", ")}${f.makers.length > 3 ? " and more" : ""}` : "the big models"}. The model reads your prompt. Your IP, key and wallet stop at Hollow.</p>
        <div className="sc-hero-ask sc-up" style={css({ "--d": "300ms" })}><Ask /></div>
        <ul className="sc-strip sc-up" style={css({ "--d": "380ms" })} aria-label="Removed before the host sees the request">
          <li>Stripped before the host</li><li><s>IP address</s></li><li><s>API key</s></li><li><s>Wallet</s></li><li><s>Headers</s></li>
          <li><a href="#preview" className="sc-link">See what leaves</a></li>
        </ul>
        {site && !ca && <div className="sc-ca sc-up" style={css({ "--d": "420ms" })}><span>{site.label || "CA"}</span><code>Coming soon</code></div>}
        {ca && (
          <div className="sc-ca sc-up" style={css({ "--d": "420ms" })}>
            <span>{site?.label || "CA"}</span>
            <code>{ca}</code>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(ca).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
        )}
      </div>
    </section>
  );
}

// ---------- one model on the gateway right now ----------
function Spotlight({ f }: { f: Facts }) {
  const m = f.cheap ?? f.chat.find((x) => x.hollow.available) ?? f.chat[0];
  const pr = m?.hollow.price;
  const rows: { i: ReactNode; k: string; v: string }[] = m ? [
    { i: <IcoBox />, k: "Maker", v: m.owned_by },
    { i: <IcoLayers />, k: "Context", v: m.hollow.context ? `${int(m.hollow.context)} tokens` : "Not listed" },
    { i: <IcoCode />, k: "Price", v: m.hollow.free_trial ? `Free on the daily trial; ${usd(pr?.input_per_1m)} in, ${usd(pr?.output_per_1m)} out per 1M after` : `${usd(pr?.input_per_1m)} in, ${usd(pr?.output_per_1m)} out per 1M tokens` },
    { i: <IcoInfo />, k: "Route", v: "Anonymized: your IP, key and wallet stop at the gateway; the host gets the prompt on a pooled key." },
  ] : [];
  return (
    <Row id="models" label="On the gateway" className="sc-spot">
      <div className="sc-term sc-rv" aria-hidden>
        <p className="sc-term-bar"><i /><i /><i /><span>request</span></p>
        <pre>{[
          "POST /v1/chat/completions",
          `model    ${m?.id ?? "…"}`,
          `host     ${m?.owned_by ?? "…"}`,
          "prompt   sent",
          "ip       ████████  dropped",
          "user     ████████  dropped",
          "key      ████████  pooled",
          "wallet   ████████  never sent",
        ].join("\n")}<span className="sc-caret" /></pre>
      </div>
      <div className="sc-spot-c">
        <H2>{m?.hollow.name ?? (f.loading ? "Loading…" : "No model online")}</H2>
        <ul className="sc-spec sc-rv">{rows.map((r) => <li key={r.k}>{r.i}<span><em>{r.k}:</em> {r.v}</span></li>)}</ul>
        <div className="sc-ctas sc-rv">
          <Link href="/chat" className="sc-btn sc-btn-solid">Chat with it <Arrow /></Link>
          <Link href="/models" className="sc-link">{f.loading ? "All models" : `All ${f.online} models`}</Link>
        </div>
      </div>
    </Row>
  );
}

// ---------- how it works ----------
function How({ f }: { f: Facts }) {
  const steps = [
    { k: "Ask", t: "Write a prompt in the chat, the playground, or your own code with an API key. Same gateway either way.", href: "/chat", link: "Open the chat" },
    { k: "Strip and route", t: "The gateway keeps the prompt and the model settings, drops your IP, key and wallet, and sends it on one pooled key per host.", href: "#preview", link: "See what leaves" },
    { k: "Prove", t: "Every charge gets a receipt: price version, tokens and cost. Receipts go into an epoch's Merkle root anyone can check.", href: "/proof", link: f.anchored ? `Epoch #${f.anchored.id} is anchored` : "Open the proof page" },
  ];
  // The section is several screens tall and its stage stays pinned while it scrolls past: the first stretch draws the
  // mark in (bottom up, like a flame catching), then each further stretch brings in the next step. Scroll position is
  // written to --p (0..1) and --i (the intro, 0..1) every frame; the step only re-renders when it changes.
  const ref = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!motionOK()) { setStep(3); el.style.setProperty("--i", "1"); el.style.setProperty("--p", "1"); return; }
    let raf = 0;
    const read = () => {
      raf = 0;
      const pin = el.firstElementChild as HTMLElement;
      const total = el.offsetHeight - pin.offsetHeight;
      const p = Math.min(1, Math.max(0, -el.getBoundingClientRect().top / Math.max(1, total)));
      el.style.setProperty("--p", p.toFixed(4));
      el.style.setProperty("--i", Math.min(1, p / 0.22).toFixed(4));
      el.style.setProperty("--s", Math.min(1, Math.max(0, (p - 0.25) / 0.7)).toFixed(4));
      setStep(p < 0.25 ? 0 : p < 0.48 ? 1 : p < 0.71 ? 2 : 3);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    return () => { cancelAnimationFrame(raf); removeEventListener("scroll", on); removeEventListener("resize", on); };
  }, []);
  return (
    <section id="how" ref={ref} className="sc-hw" data-step={step}>
      <div className="sc-hw-pin">
        <p className="sc-side" aria-hidden>How it works</p>
        <div className="sc-hw-c">
          <div className="sc-hw-art" aria-hidden>
            {[1, 2, 3].map((n) => <i key={n} className="sc-hw-frame" data-n={n} data-on={step >= n ? "" : undefined} />)}
            <div className="sc-hw-mark"><Mark size="100%" /></div>
            <span className="sc-hw-scan" />
            <p className="sc-hw-count sc-px"><b>{step ? `0${step}` : "00"}</b> / 03</p>
          </div>
          <div className="sc-hw-text">
            <div className="sc-hw-head">
              <H2 sub="One gateway between you and the model hosts. It keeps what the model needs and stops what would point back to you.">Why and how?</H2>
            </div>
            <div className="sc-hw-bar" aria-hidden><i /></div>
            <ol className="sc-steps">
              {steps.map((x, i) => (
                <li key={x.k} data-state={step === i + 1 ? "on" : step > i + 1 ? "done" : "next"}>
                  <b className="sc-px">0{i + 1}</b>
                  <div><h3>{x.k}</h3><p>{x.t}</p><a href={x.href} className="sc-link">{x.link}</a></div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- the numbers, all read from the API ----------
function Stats({ f }: { f: Facts }) {
  const lo = f.chat.map((m) => m.hollow.price.output_per_1m).filter((v): v is number => v != null);
  const cells = [
    { n: f.loading ? "—" : String(f.online), l: "models online" },
    { n: f.loading ? "—" : String(f.makers.length), l: "model makers" },
    { n: f.loading ? "—" : String(f.free.length), l: "free on the trial" },
    f.trial?.enabled ? { n: String(f.trial.chat_per_day), l: "free chats a day" } : { n: lo.length ? usd(Math.min(...lo)) : "—", l: "per 1M tokens, from" },
  ];
  return (
    <section className="sc-stats" aria-label="The gateway right now">
      {cells.map((c, i) => <div key={c.l} className="sc-rv" style={css({ "--d": `${i * 60}ms` })}><b className="sc-px">{c.n}</b><span>{c.l}</span></div>)}
    </section>
  );
}

// ---------- status ----------
function StatusTable({ f }: { f: Facts }) {
  const rows: { what: string; note: string; tone: Tone; href: string }[] = [
    { what: "Anonymized chat", note: "Identity stripped, one pooled key per host, streamed answers.", tone: f.tone.chat, href: "/chat" },
    { what: "Free trial", note: "Free models with a browser puzzle instead of an account; a shared daily cap.", tone: f.tone.trial, href: "/chat" },
    { what: "Image generation", note: "Job queue, one-time download, nothing kept after it.", tone: f.tone.image, href: "/app/media" },
    { what: "API keys", note: f.noChain ? "Built; keys spend a balance, so they open once deposits do." : "Keys scoped per model; the same gateway as the app.", tone: f.noChain ? "preview" : "live", href: "/app/keys" },
    { what: "Sealed tier", note: f.tone.sealed === "planned" ? "Built and tested; no enclave host is connected on this deployment yet." : f.devBuild ? "Works end to end against a development enclave. No hardware enclave yet." : "Prompts encrypted to an attested enclave.", tone: f.tone.sealed, href: "/app/sealed" },
    { what: "Stablecoin balance", note: f.noChain ? "Deposits open once the contracts are on Base." : f.testChain ? "Deposits and withdrawals run on a test chain on this deployment." : "Deposit, spend and withdraw stablecoins.", tone: f.noChain ? "planned" : f.testChain ? "preview" : "live", href: "/app/deposit" },
    { what: "Receipts anchored on-chain", note: f.anchored ? `Latest anchored epoch #${f.anchored.id}.` : "Receipts are kept; no epoch root has been anchored yet.", tone: f.tone.anchor, href: "/proof" },
    { what: "Video and music", note: f.video.length ? `${f.video.filter((m) => m.hollow.available).length} of ${f.video.length} models online.` : "No host set up.", tone: f.tone.video, href: "/app/media" },
    { what: "Pay per call from a wallet", note: f.pay?.enabled ? "x402: one request paid with a signed USDC authorization." : "Built (x402), switched off on this deployment.", tone: f.tone.pay, href: "/docs" },
  ];
  const live = rows.filter((r) => r.tone === "live").length;
  return (
    <Row id="status" label="Status">
      <H2 sub={<>{f.loading ? "Reading the API…" : `${live} of ${rows.length} work on this deployment right now.`} Read from the API, not a promise.</>}>What works today.</H2>
      <div className="sc-table sc-rv">
        {rows.map((r) => (
          <Link key={r.what} href={r.href} className="sc-tr">
            <b>{r.what}{betaFeature(r.href) && <BetaTag />}</b><span>{r.note}</span><Dot tone={r.tone} />
          </Link>
        ))}
      </div>
    </Row>
  );
}

// ---------- try it: ask a model, or preview what leaves ----------
function TryIt({ f }: { f: Facts }) {
  const [text, setText] = useState("");
  const [out, setOut] = useState<Outgoing | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const model = f.cheap?.id ?? f.chat[0]?.id;
  const run = async (q = text.trim()) => {
    if (!q || !model || busy) return;
    setBusy(true); setErr(null);
    try { setOut(await post<Outgoing>("/v1/outgoing", { model, messages: [{ role: "user", content: q }], user: "you@example.com", metadata: { device: "laptop" } })); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  // show a first preview without waiting for the visitor, so the panel is never empty
  useEffect(() => { if (model && !out && !err) run("hi"); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [model]);
  return (
    <Row id="preview" label="Try it">
      <H2 sub="Preview the exact request the host would get for your prompt. The preview sends nothing and charges nothing.">Paste a prompt. See what leaves.</H2>
      <div className="sc-try">
        <div className="sc-box sc-rv">
          <h3>What the host would get</h3>
          <form className="sc-paste" onSubmit={(e) => { e.preventDefault(); run(); }}>
            <label htmlFor="sc-paste" className="sr-only">Prompt to preview</label>
            <input id="sc-paste" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a prompt to preview" maxLength={4000} autoComplete="off" />
            <button className="sc-btn sc-btn-solid" disabled={!text.trim() || busy}>{busy ? "…" : "Preview"}</button>
          </form>
          {err && <p className="sc-ask-err" role="alert">Couldn&apos;t reach the gateway: {err}</p>}
          {!out && !err && <p className="sc-dim">Asking the gateway…</p>}
          {out && (
            <ul className="sc-rows">
              <li><span>Sent to</span><b>{out.host_adapter} · {new URL(out.request.url).host}</b><em>host</em></li>
              <li><span>Model</span><b>{out.model}</b><em>sent</em></li>
              <li><span>Key</span><b>{out.request.headers.Authorization ?? "pooled"}</b><em>shared</em></li>
              {out.dropped_fields.map((d) => <li key={d} data-x><span>Field</span><b>{d}</b><em>dropped</em></li>)}
              {out.not_sent.slice(0, 4).map((d) => <li key={d} data-x><span>Never</span><b>{d}</b><em>not sent</em></li>)}
            </ul>
          )}
        </div>
      </div>
    </Row>
  );
}

// ---------- get the app: install the site, or use the terminal ----------
// shortcut: flip once `hollow-ai` is published to npm; until then the card says so instead of offering a dead command
const NPM_PUBLISHED = false;
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
function Get() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [origin, setOrigin] = useState("https://your-hollow");
  useEffect(() => {
    setOrigin(location.origin);
    const on = (e: Event) => { e.preventDefault(); setPrompt(e as InstallPrompt); };
    addEventListener("beforeinstallprompt", on);
    return () => removeEventListener("beforeinstallprompt", on);
  }, []);
  const install = async () => { if (!prompt) return; await prompt.prompt(); await prompt.userChoice; setPrompt(null); };
  return (
    <Row id="get" label="Get Hollow">
      <H2 sub="Install the chat as an app on your Mac or phone, or ask from your terminal. Same gateway, same free trial.">On your dock. In your shell.</H2>
      <div className="sc-get">
        <div className="sc-box sc-rv">
          <h3>macOS and Windows</h3>
          <ol className="sc-get-steps">
            <li><b>Chrome or Edge:</b> click Install in the address bar, or the menu, then Install Hollow.</li>
            <li><b>Safari on macOS:</b> File, then Add to Dock.</li>
          </ol>
          {prompt && <button type="button" className="sc-btn sc-btn-solid" onClick={install}>Install Hollow</button>}
        </div>
        <div className="sc-box sc-rv">
          <h3>Android and iPhone</h3>
          <ol className="sc-get-steps">
            <li><b>Android, Chrome:</b> open the menu, then Install app.</li>
            <li><b>iPhone, Safari:</b> tap Share, then Add to Home Screen.</li>
          </ol>
          <p className="sc-dim">It opens straight into the chat, full screen, with its own icon.</p>
        </div>
        <div className="sc-box sc-rv">
          <h3>Terminal</h3>
          <pre className="sc-get-code"><code>{`npm i -g hollow-ai\nhollow config url ${origin}\nhollow "your question"`}</code></pre>
          <p className="sc-dim">{NPM_PUBLISHED ? "Needs Node 18 or later. Run hollow alone for a chat, hollow models for the list." : "Not on npm yet. It needs Node 18 or later and uses the free trial, or your API key with hollow login."}</p>
        </div>
      </div>
    </Row>
  );
}

// ---------- faq ----------
function Faq({ f }: { f: Facts }) {
  const items: { q: string; a: string; href: string; link: string }[] = [
    { q: "What does the model host see?", a: "The prompt and the model settings. Not your IP, key, wallet or the user field: those stop at the gateway. On the Sealed tier the gateway can't read the prompt either.", href: "#preview", link: "See a live preview" },
    { q: "Do you store my prompts?", a: "No. Your chat history is kept in this browser. The gateway keeps the receipt of each call: model, tokens and cost.", href: "/proof", link: "What a receipt holds" },
    { q: "Do I have to trust you?", a: `On the anonymized tier, yes: the gateway reads the prompt in memory to pass it on. Requests aren't logged, prompts and replies aren't kept, and an IP is only held as a keyed hash that changes every day, for rate limits.${f.tone.sealed === "live" ? " The Sealed tier encrypts the prompt in your browser so the gateway holds only ciphertext." : " The Sealed tier, which removes that trust, isn't live on this deployment yet."}`, href: "/app/sealed", link: "About the Sealed tier" },
    { q: "What does it cost?", a: f.noChain ? "Nothing during the beta: every model runs on the daily free trial. Once deposits open, calls past the trial are billed per token from a stablecoin balance at the listed price." : "Free models cost nothing up to the daily trial. Paid models are billed per token from a stablecoin balance at the listed price.", href: "/models", link: "See the prices" },
    { q: "Do I need a wallet?", a: `Not for the free models: ${f.free.length || "several"} of them work after a short browser puzzle. A wallet is needed for paid models and API keys.`, href: "/chat", link: "Open the chat" },
    { q: "Can I call it from my own code?", a: "Yes. /v1 speaks the OpenAI and Anthropic request formats, so existing SDKs work with a Hollow key and base URL.", href: "/docs", link: "Read the docs" },
    { q: "Is it on mainnet?", a: f.noChain ? "Not yet. Hollow is in beta: chat, images and the API run today on the free trial; the contracts go to Base next." : f.testChain ? "Not yet. This deployment runs its contracts on a test chain." : "Yes. The status table shows the chain this deployment uses.", href: "#status", link: "See the status" },
    { q: "What can't Hollow do?", a: "Hide what you type: if the prompt names you, the host reads it. Stop a host logging prompt text on the anonymized tier. Make an answer correct: a receipt proves the charge, not the reply.", href: "/docs", link: "Read the limits" },
  ];
  return (
    <Row id="faq" label="FAQ">
      <H2>Plain answers.</H2>
      <div className="sc-faq">
        {items.map((x, i) => (
          <details key={x.q} className="sc-q sc-rv" open={i === 0}>
            <summary><span>{x.q}</span><i aria-hidden /></summary>
            <p>{x.a}</p>
            <a href={x.href} className="sc-link">{x.link}</a>
          </details>
        ))}
      </div>
    </Row>
  );
}

// ---------- footer ----------
function Footer({ f, base = "" }: { f: Facts; base?: string }) {
  const build = useStatus().data?.build ?? "dev";
  return (
    <footer className="sc-footer">
      <div className="sc-foot-in">
        <nav className="sc-foot-l" aria-label="Footer">
          <Link href="/chat">Chat</Link><Link href="/models">Models</Link><Link href="/docs">Docs</Link><Link href="/proof">Proof</Link><Link href="/status">Status</Link><a href={`${base}#preview`}>Outgoing preview</a><a href={`${base}#get`}>Download</a>
        </nav>
        <p className="sc-foot-m">© Hollow · public beta · build {build}</p>
        <nav className="sc-foot-r" aria-label="Follow Hollow"><SocialLinks /></nav>
      </div>
      <p className="sc-legal"><b>Beta.</b> Things change and break. Start with small amounts. Nothing here is financial advice. {f.chainId ? `${chainCfg(f.chainId)?.name ?? "Chain"} · ` : ""}{f.chain ? `block ${int(f.chain.block)}` : "chain not indexed"} · <a href={base ? "/" : "#top"}>Back to top ↑</a></p>
    </footer>
  );
}

export function Scout({ fontClass }: { fontClass: string }) {
  const f = useFacts();
  useReveal();
  return (
    <div className={`sc sc-x ${fontClass}`} id="top">
      <Nav />
      <main className="sc-main">
        <Hero f={f} />
        <Spotlight f={f} />
        <How f={f} />
        <Stats f={f} />
        <StatusTable f={f} />
        <TryIt f={f} />
        <Get />
        <Faq f={f} />
      </main>
      <Footer f={f} />
    </div>
  );
}

/** The landing's header and footer for the other public pages (docs, models, proof, status), so every page shares one frame. */
export function ScoutNav() {
  return <div className="sc sc-x sc-chrome"><Nav base="/" /></div>;
}
export function ScoutFooter() {
  const f = useFacts();
  return <div className="sc sc-x sc-chrome"><Footer f={f} base="/" /></div>;
}
