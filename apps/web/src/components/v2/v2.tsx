"use client";
// The homepage: Hollow as one long scroll film, after the structure and motion of a product-studio site: a dark portal hero
// that dives into a tunnel of dots, a halftone edge into the light, a pinned four-step build, LED-panel devices,
// a sticky "how it fits" switcher, mini-UI cards, a counter and a portal back out. All copy and numbers are Hollow's.
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Mark } from "@/components/brand";
import { post } from "@/lib/api/client";
import type { Outgoing } from "@/lib/api/types";
import { CHAINS, explorerAddress } from "@/lib/chains";
import { useModels, useSite, useStatus } from "@/lib/queries";
import { InstallButtons } from "./install";
import { edge, led, loadMask, portal, type GlyphName, type LedContent, type Prog } from "./scenes";

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** A tall section whose first child stays pinned; progress through it (0..1) goes to --p and to prog.p. */
function useStage<T extends HTMLElement>(onP?: (p: number) => void) {
  const ref = useRef<T>(null);
  const prog = useRef<Prog>({ p: 0 });
  const cb = useRef(onP);
  cb.current = onP;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const pin = el.firstElementChild as HTMLElement;
      const p = clamp(-el.getBoundingClientRect().top / Math.max(1, el.offsetHeight - pin.offsetHeight));
      prog.current.p = p;
      el.style.setProperty("--p", p.toFixed(4));
      cb.current?.(p);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(read); };
    read();
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    return () => { cancelAnimationFrame(raf); removeEventListener("scroll", on); removeEventListener("resize", on); };
  }, []);
  return [ref, prog.current] as const;
}

/** Fades and lifts .v2-rv elements in once they enter the screen. */
function useReveal() {
  useEffect(() => {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.setAttribute("data-in", ""); io.unobserve(e.target); } }), { rootMargin: "0px 0px -12% 0px" });
    document.querySelectorAll(".v2-rv").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

/** Everything the page says comes from here: the model list, the status, and a real outgoing preview. */
function useFacts() {
  const list = useModels().data?.data ?? [];
  const all = list.filter((m) => !m.id.startsWith("hollow-") && m.hollow.available);
  const st = useStatus().data;
  const chat = all.filter((m) => m.hollow.kind === "chat");
  const free = chat.filter((m) => m.hollow.free_trial);
  const count: Record<string, number> = {};
  for (const m of all) count[m.owned_by] = (count[m.owned_by] ?? 0) + 1;
  const makers = Object.keys(count);
  const sealedLive = list.some((m) => m.hollow.tier === "sealed" && m.hollow.available && !/echo/.test(m.id)) && st?.build !== "dev";
  // the same preview the landing shows: what the host would get for a short prompt (sends nothing, charges nothing)
  const probe = [...free].sort((a, b) => (a.hollow.price.output_per_1m ?? 0) - (b.hollow.price.output_per_1m ?? 0))[0]?.id;
  const [out, setOut] = useState<Outgoing | null>(null);
  useEffect(() => {
    if (!probe) return;
    post<Outgoing>("/v1/outgoing", { model: probe, messages: [{ role: "user", content: "hi" }], user: "you@example.com", metadata: { device: "laptop" } }).then(setOut, () => setOut(null));
  }, [probe]);
  return { total: all.length, chat: chat.length, free: free.length, makers, count, out, epoch: st?.last_epoch?.id ?? null, sealedLive };
}
type Facts = ReturnType<typeof useFacts>;

function Portal({ mode, prog }: { mode: "in" | "out"; prog: Prog }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let stop = () => {}, dead = false;
    const start = (m: Awaited<ReturnType<typeof loadMask>> | null) => { if (!dead && cv.current) stop = portal(cv.current, prog, m, mode); };
    loadMask("/brand/hollow-mark.png").then(start, () => start(null));
    return () => { dead = true; stop(); };
  }, [mode, prog]);
  return <canvas ref={cv} className="v2-cv" aria-hidden />;
}

function Edge({ flip }: { flip?: boolean }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => (cv.current ? edge(cv.current, flip) : undefined), [flip]);
  return <div className="v2-edge" data-flip={flip || undefined} aria-hidden><canvas ref={cv} /></div>;
}

/** The LED device: a dark bezel, a dot-matrix screen, a status strip underneath. */
function Device({ content, tone = "orange", label, size = "m", className = "" }: { content: LedContent; tone?: "orange" | "grey"; label: string; size?: "s" | "m" | "l"; className?: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const cur = useRef({ c: content, tone });
  cur.current = { c: content, tone };
  useEffect(() => (cv.current ? led(cv.current, () => cur.current) : undefined), []);
  return (
    <div className={`v2-dev v2-dev-${size} ${className}`}>
      <div className="v2-dev-screen"><canvas ref={cv} aria-hidden /></div>
      <div className="v2-dev-strip"><i data-tone={tone} /><span>{label}</span><b aria-hidden>▪▪▪▪</b></div>
    </div>
  );
}

const Arrow = () => <svg viewBox="0 0 16 16" aria-hidden><path d="M3 8h10M9 4l4 4-4 4" /></svg>;

// ---------- the dock ----------
/** The floating pill. On the homepage it opens once you're past the hero; on the other pages it's open from the start. */
export function Dock({ always = false }: { always?: boolean }) {
  const [open, setOpen] = useState(always);
  useEffect(() => {
    if (always) return;
    const on = () => setOpen(scrollY > innerHeight * 3);
    on();
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, [always]);
  return (
    <nav className="v2-dock" data-open={open || undefined} aria-label="Hollow">
      <Link href="/" className="v2-dock-mark" aria-label="Hollow home"><Mark size={18} /></Link>
      <div className="v2-dock-links"><a href="/#story">How</a><Link href="/models">Models</Link><a href="/#get">Get</a><Link href="/docs">Docs</Link></div>
      <Link href="/chat" className="v2-btn">Start chat <Arrow /></Link>
    </nav>
  );
}

// ---------- 1. the portal in, statements inside the tunnel ----------
/** the contract address set in /admin; "Coming soon" until one is set */
function Ca() {
  const site = useSite().data;
  const [copied, setCopied] = useState(false);
  const ca = site?.ca;
  if (!site) return null;
  if (!ca) return <div className="v2-ca"><b>{site.label || "CA"}</b><span>Coming soon</span></div>;
  const href = /^0x/.test(ca) && CHAINS[0] ? explorerAddress(CHAINS[0].id, ca) : null;
  return (
    <div className="v2-ca">
      <b>{site?.label || "CA"}</b>
      {href ? <a href={href} target="_blank" rel="noreferrer">{ca}</a> : <code>{ca}</code>}
      <button type="button" onClick={() => navigator.clipboard?.writeText(ca).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); })}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

function Hero({ f }: { f: Facts }) {
  const lines: [string, string][] = [
    ["The model reads your prompt.", "It never learns who sent it."],
    ["Your IP, key and wallet", "stop at the gateway."],
    [`One door to ${f.total || "every"} models.`, `From ${f.makers.length || "the"} labs you know.`],
    ["A receipt for every call.", "Model, tokens and cost."],
  ];
  const [idx, setIdx] = useState(-1);
  const [ref, prog] = useStage<HTMLElement>((p) => setIdx(p < 0.24 ? -1 : Math.min(lines.length - 1, Math.floor(((p - 0.24) / 0.72) * lines.length))));
  return (
    <section ref={ref} className="v2-hero">
      <div className="v2-pin">
        <Portal mode="in" prog={prog} />
        <div className="v2-hero-copy">
          <h1 className="v2-h1">Ask any model.<br /><em>Stay nameless.</em></h1>
          <Ca />
        </div>
        <div className="v2-tun">
          {lines.map(([a, b], i) => (
            <p key={i} data-state={i === idx ? "on" : i < idx ? "past" : "next"} aria-hidden={i !== idx}>{a}<br /><span>{b}</span></p>
          ))}
        </div>
      </div>
    </section>
  );
}

// ---------- 2. the build: a rail of steps and one panel that comes together ----------
const STOPS = [["Step 0", "Prompt"], ["Step 1", "Strip"], ["Step 2", "Route"], ["Step 3", "Receipt"]];
const HEADS: [string, string][] = [
  ["Tell it what you need.", "One prompt is enough to start."],
  ["Strip it down.", "Only what the model needs. Nothing that names you."],
  ["Route it.", "One pooled key. The host sees Hollow."],
  ["Get the receipt.", "Model, tokens and cost, written down."],
];
const MSG = "Here are five years of revenue notes. What are they really telling us?";
function Story({ f }: { f: Facts }) {
  const [s, setS] = useState(0); // continuous step position, 0..4
  const [ref] = useStage<HTMLElement>((p) => setS(Math.round(p * 4 * 0.9999 * 100) / 100));
  const step = Math.min(3, Math.floor(s));
  const frac = s - step;
  const typed = step === 0 ? MSG.slice(0, Math.round(clamp(frac * 1.5) * MSG.length)) : MSG;
  const [draft, setDraft] = useState("");
  const go = () => { window.location.href = draft.trim() ? `/chat?q=${encodeURIComponent(draft.trim())}` : "/chat"; };
  const toast = step === 0 && frac > 0.72 ? "Prompt sent" : step === 3 && frac > 0.55 ? "Receipt signed" : null;
  return (
    <section ref={ref} id="story" className="v2-story" style={{ ["--s" as string]: s } as CSSProperties}>
      <div className="v2-pin v2-story-pin">
        <div className="v2-rail" aria-label={`Step ${step} of 3: ${STOPS[step][1]}`}>
          <ol className="v2-rail-track">
            {STOPS.map(([a, b], i) => <li key={b} data-on={i <= step || undefined} data-now={i === step || undefined}><span>{a}</span><b>{b}</b><i /></li>)}
          </ol>
        </div>
        <div className="v2-story-heads">
          {HEADS.map(([a, b], i) => <h2 key={a} className="v2-h2" data-state={i === step ? "on" : i < step ? "past" : "next"} aria-hidden={i !== step}>{a}<br /><span>{b}</span></h2>)}
        </div>
        <div className="v2-stage">
          <form className="v2-card v2-msg" data-gone={step > 0 || undefined} onSubmit={(e) => { e.preventDefault(); go(); }}>
            <p className="v2-msg-to"><span>To</span><b>Hollow chat</b></p>
            <textarea className="v2-msg-body" aria-label="Ask anything" rows={3} value={draft} placeholder={typed} onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }} />
            <div className="v2-msg-bar"><span className="v2-chip">Enter to open chat</span><button type="submit" className="v2-send" aria-label="Open in chat"><Arrow /></button></div>
          </form>
          <Panel level={step} out={f.out} epoch={f.epoch} />
          <p className="v2-toast" data-on={toast ? "" : undefined}><i />{toast ?? "Receipt signed"}</p>
        </div>
      </div>
    </section>
  );
}
/** The request inspector: a skeleton at step 1, laid out at 2, live at 3. */
function Panel({ level, out, epoch }: { level: number; out: Outgoing | null; epoch: string | null }) {
  const kept = out ? Object.keys(out.request.body) : ["model", "messages", "max_tokens"];
  const never = out?.not_sent ?? ["your IP address", "your API key or session", "your wallet address", "the `user` field", "request headers"];
  const cell = (k: string, body: ReactNode, cls = "") => (
    <div className={`v2-cell ${cls}`}><div className="v2-sk"><i /><i /><i /></div><div className="v2-ct"><p className="v2-cell-k">{k}</p>{body}</div></div>
  );
  return (
    <div className="v2-panel" data-level={level} aria-hidden={level === 0}>
      <p className="v2-panel-tag">Example request</p>
      <aside className="v2-panel-side"><b><i />Request</b><span data-on>Overview</span><span>Fields</span><span>Route</span><span>Receipt</span></aside>
      <div className="v2-panel-main">
        <h3 className="v2-panel-h">Request, inspected.</h3>
        {cell("Kept", <ul className="v2-kv">{kept.slice(0, 4).map((k) => <li key={k}>{k}</li>)}</ul>)}
        {cell("Tokens", <svg className="v2-spark" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden><path d="M0 52 C30 48 45 40 70 38 S120 22 140 20 S180 8 200 4" /><path d="M0 52 C30 48 45 40 70 38 S120 22 140 20 S180 8 200 4 V60 H0Z" className="v2-spark-fill" /></svg>, "v2-cell-wide")}
        {cell("Never sent", <ul className="v2-kv v2-kv-x">{never.slice(0, 5).map((k) => <li key={k}>{k.replace(/^your /, "").replace(/`/g, "")}</li>)}</ul>)}
        {cell("Sent to", <p className="v2-big">{out ? new URL(out.request.url).host : "the model host"}<small>{out ? `${out.host_adapter} · pooled key` : "pooled key"}</small></p>)}
        {cell("The finding", <p className="v2-big">0 of {never.length}<small>identifiers reached the host</small></p>, "v2-cell-wide")}
        {cell("Receipt", <ul className="v2-kv v2-kv-ok"><li>model</li><li>tokens in · out</li><li>{epoch === null ? "epochs: none yet" : `epoch #${epoch}`}</li></ul>)}
      </div>
    </div>
  );
}

// ---------- 3. dark: the device with the count, then the labs drifting past ----------
const SPOTS = [[64, 10], [84, 18], [58, 30], [86, 40], [68, 52], [56, 66], [84, 72], [70, 86], [60, 98], [88, 106], [74, 116]];
function Dark({ f }: { f: Facts }) {
  const [ref] = useStage<HTMLElement>();
  const names = f.makers.length ? f.makers : ["Anthropic", "Google", "OpenAI"];
  return (
    <div className="v2-dark">
      <section className="v2-wrap v2-shipped">
        <Device content={{ text: f.total ? String(f.total) : "0" }} label="Models available" size="l" className="v2-rv" />
        <div className="v2-rv">
          <h2 className="v2-h2 v2-on-dark">Prompt first.<br />Name never.<br /><span>A receipt for every call.</span></h2>
          <p className="v2-dim-dark">Hollow sits between you and every model host. It keeps what the model needs, leaves out what would point back to you, and writes down what each call cost.</p>
        </div>
      </section>
      <section ref={ref} className="v2-labs">
        <div className="v2-pin v2-labs-pin">
          <h2 className="v2-h2 v2-on-dark v2-labs-h">Labs behind<br />the models</h2>
          <ul className="v2-labs-names" aria-label="Model makers">
            {names.map((n, i) => {
              const [x, y] = SPOTS[i % SPOTS.length];
              return <li key={n} style={{ left: `${x}%`, top: `${y}%`, ["--s" as string]: 0.7 + (i % 3) * 0.3, ["--o" as string]: 0.55 + ((i * 7) % 5) / 10 } as CSSProperties}><i aria-hidden />{n}{f.count[n] ? <small>{f.count[n]}</small> : null}</li>;
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}

// ---------- 4. how it fits: a sticky device that switches as you scroll ----------
const fits = (f: Facts): { k: string; g: GlyphName; t: string; href: string }[] => [
  { k: "Chat", g: "chat", t: "Every model in one chat. Switch mid-conversation; your history stays in this browser, not on a server.", href: "/chat" },
  { k: "API", g: "arrow", t: "OpenAI and Anthropic request formats. Change the base URL and the key, keep the rest of your code.", href: "/docs" },
  { k: "Sealed", g: "lock", t: f.sealedLive ? "Encrypt the prompt in your browser so the gateway only ever holds ciphertext on its way to the enclave." : "In preview: the prompt is encrypted in your browser for an enclave. On this deployment only a test model answers.", href: "/app/sealed" },
  { k: "Receipts", g: "receipt", t: f.epoch === null ? "Model, tokens and cost for every call. Epochs that roll receipts into a checkable root haven't started on this deployment yet." : "Model, tokens and cost for every call, grouped into epochs you can check on the proof page.", href: "/proof" },
];
function Fit({ f }: { f: Facts }) {
  const FITS = fits(f);
  const [i, setI] = useState(0);
  const [ref] = useStage<HTMLElement>((p) => setI(Math.min(3, Math.floor(p * 4 * 0.9999))));
  return (
    <section ref={ref} id="fit" className="v2-fit">
      <div className="v2-pin v2-fit-pin">
        <div className="v2-wrap v2-fit-in">
          <div className="v2-fit-head">
            <h2 className="v2-h2">How Hollow fits your work</h2>
            <p className="v2-sub">Use it in the chat, from your own code, sealed end to end, or just to check what you paid for.</p>
          </div>
          <div className="v2-fit-body">
            <ol className="v2-fit-dots" aria-hidden>{FITS.map((x, n) => <li key={x.k} data-on={n === i || undefined} />)}</ol>
            <div className="v2-fit-text">
              {FITS.map((x, n) => (
                <div key={x.k} data-state={n === i ? "on" : n < i ? "past" : "next"} aria-hidden={n !== i}>
                  <h3>{x.k}</h3><p>{x.t}</p><Link href={x.href} className="v2-link" tabIndex={n === i ? 0 : -1}>Explore <Arrow /></Link>
                </div>
              ))}
            </div>
            <Device content={{ glyph: FITS[i].g }} label={FITS[i].k} size="l" className="v2-fit-dev" />
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------- 5. why: mini-UI cards with plain captions ----------
function Why({ f }: { f: Facts }) {
  const ratio = f.chat ? f.free / f.chat : 0;
  return (
    <section id="why" className="v2-why">
      <div className="v2-wrap">
        <h2 className="v2-h2 v2-rv">The difference between being read<br />and being known?<br /><span>The gateway.</span></h2>
        <p className="v2-sub v2-rv">Here&apos;s what changes when a request goes through Hollow instead of straight to a model host.</p>
        <div className="v2-cases">
          <figure className="v2-case v2-rv">
            <div className="v2-case-art v2-art-tiles">
              <div className="v2-tile-a"><p>Fields sent</p><ul>{(f.out ? Object.keys(f.out.request.body) : ["model", "messages"]).slice(0, 3).map((k) => <li key={k}>{k}</li>)}</ul></div>
              <div className="v2-tile-b"><b>{f.out?.not_sent.length ?? 5}</b><p>things never sent to the host</p></div>
              <div className="v2-tile-c"><b>1</b><p>pooled key per host</p></div>
            </div>
            <figcaption><b>Strip</b>{f.out ? `Never sent: ${f.out.not_sent.join(", ").replace(/`/g, "")}.` : "Your IP, key, wallet and user field never leave the gateway."}</figcaption>
          </figure>
          <figure className="v2-case v2-rv">
            <div className="v2-case-art v2-art-gauge">
              <svg viewBox="0 0 120 70" aria-hidden><path d="M10 64a50 50 0 0 1 100 0" className="v2-g-bg" /><path d="M10 64a50 50 0 0 1 100 0" className="v2-g-fg" pathLength={1} style={{ ["--g" as string]: ratio } as CSSProperties} /></svg>
              <b>{f.chat ? `${Math.round(ratio * 100)}%` : "…"}</b>
              <p>of chat models free today</p>
            </div>
            <figcaption><b>Trial</b>{f.chat ? `${f.free} of ${f.chat} chat models run on the daily free trial.` : "Free models run on the daily trial."}</figcaption>
          </figure>
          <figure className="v2-case v2-case-wide v2-rv">
            <div className="v2-case-art v2-art-dark">
              <div className="v2-float"><p className="v2-float-k"><i /> One key</p><b>1 → {f.total || "N"}</b><p>models behind one Hollow key</p></div>
            </div>
            <figcaption><b>API</b>One key and one base URL instead of an account at every lab.</figcaption>
          </figure>
          <figure className="v2-case v2-rv">
            <div className="v2-case-art v2-art-list">
              {[...f.makers].sort((a, b) => f.count[b] - f.count[a]).slice(0, 6).map((m) => <p key={m} style={{ ["--w" as string]: `${(f.count[m] / Math.max(1, ...Object.values(f.count))) * 100}%` } as CSSProperties}><span>{m}</span><i /><em>{f.count[m]}</em></p>)}
            </div>
            <figcaption><b>Labs</b>{f.makers.length ? `${f.total} models from ${f.makers.length} makers, counted from the live model list.` : "Model makers, one place to ask them."}</figcaption>
          </figure>
          <figure className="v2-case v2-rv">
            <div className="v2-case-art v2-art-receipt">
              <p className="v2-rc-h">Receipt <span>example</span></p>
              <dl><div><dt>Model</dt><dd>claude-sonnet-5.5</dd></div><div><dt>Tokens</dt><dd>412 · 286</dd></div><div><dt>Epoch</dt><dd>{f.epoch === null ? "none yet" : `#${f.epoch}`}</dd></div></dl>
            </div>
            <figcaption><b>Proof</b>{f.epoch === null ? "Every call gets a receipt. Epochs that roll receipts into a checkable root haven’t started here yet." : "Every call gets a receipt, grouped into epochs on the proof page."}</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}

// ---------- 6. dark: three rules with small devices ----------
function Rules() {
  const rules: [GlyphName, string, string][] = [
    ["eye", "Drop by default", "Anything that isn't the prompt or the model settings is removed before the request leaves."],
    ["lock", "Pool the keys", "Hosts see one key per host, shared by everyone. Your calls blend into the crowd."],
    ["receipt", "Receipt everything", "Each call is written down with its model, tokens and cost."],
  ];
  return (
    <section className="v2-rules">
      <div className="v2-wrap">
        <h2 className="v2-h2 v2-on-dark v2-rv">Nameless by default.<br /><span>Three rules behind every call.</span></h2>
        <div className="v2-rules-row">
          <ol className="v2-rules-list">
            {rules.map(([g, h, t], n) => (
              <li key={h} className="v2-rv" style={{ transitionDelay: `${n * 90}ms` }}>
                <Device content={{ glyph: g }} label={`0${n + 1}`} size="s" />
                <h3>{h}</h3><p>{t}</p>
              </li>
            ))}
          </ol>
          <p className="v2-rules-side v2-rv">One gateway that does one job: get your question to the model without your name attached, and write down what it cost.<Link href="/docs" className="v2-link">Read the docs <Arrow /></Link></p>
        </div>
      </div>
    </section>
  );
}

// ---------- 7. the counters ----------
function useCount(to: number, from: number, run: boolean) {
  const [v, setV] = useState(from);
  useEffect(() => {
    if (!run) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => { const k = clamp((t - t0) / 1600); setV(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, from, run]);
  return v;
}
function Count({ f }: { f: Facts }) {
  const ref = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setRun(true); io.disconnect(); } }, { threshold: 0.5 });
    if (ref.current) io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  const ids = useCount(0, f.out?.not_sent.length ?? 5, run);
  const models = useCount(f.total, 0, run && f.total > 0);
  return (
    <section className="v2-count">
      <div className="v2-wrap">
        <h2 className="v2-h2 v2-rv">Your next question<br /><span>doesn&apos;t need your name.</span></h2>
        <div ref={ref} className="v2-count-row">
          <figure><Device content={{ text: String(ids) }} tone="grey" label="Host" /><figcaption>Identifiers the host gets from you</figcaption></figure>
          <figure><Device content={{ text: String(models) }} label="Live" /><figcaption className="v2-or">Models one click away</figcaption></figure>
        </div>
      </div>
    </section>
  );
}

// ---------- 8. the portal out ----------
function End() {
  const [ref, prog] = useStage<HTMLElement>();
  return (
    <section ref={ref} className="v2-end">
      <div className="v2-pin">
        <Portal mode="out" prog={prog} />
        <div className="v2-end-copy">
          <h2 className="v2-h2 v2-on-dark">Skip the account.<br />Your first prompt is one click away.</h2>
          <Link href="/chat" className="v2-end-pill"><span>Ask anything, nameless</span><b className="v2-btn">Start chat <Arrow /></b></Link>
        </div>
      </div>
    </section>
  );
}

// ---------- get the app: install the site, or use the terminal ----------
function Get() {
  const [origin, setOrigin] = useState("https://runhollow.xyz");
  useEffect(() => setOrigin(location.origin), []);
  return (
    <section id="get" className="v2-wrap v2-get">
      <h2 className="v2-h2 v2-rv">On your dock.<br /><span>In your shell.</span></h2>
      <p className="v2-sub v2-rv">Install the chat as an app on your Mac or phone, or ask from your terminal. Same gateway, same free trial.</p>
      <div className="v2-get-grid">
        <div className="v2-get-card v2-get-app v2-rv">
          <h3>Download the app</h3>
          <p>Hollow installs from the browser as an app with its own icon and window, and opens straight into the chat. Nothing to unzip, and it stays up to date.</p>
          <InstallButtons btn="v2-btn" />
          <p>iPhone: in Safari, tap Share, then Add to Home Screen.</p>
        </div>
        <div className="v2-get-card v2-rv">
          <h3>Terminal</h3>
          <pre className="v2-get-code"><code>{`npm i -g ${origin}/hollow-ai.tgz
hollow login
hollow "your question"`}</code></pre>
          <p>Needs Node 18 or later. <code>hollow login</code> opens <Link href="/app/keys">the key page</Link>; without a key the free daily trial is used. <Link href="/docs#download">More in the docs</Link>.</p>
        </div>
      </div>
    </section>
  );
}

const SOCIAL: [string, string, string][] = [
  ["X", "https://x.com/runhollow_ai", "M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"],
  ["GitHub", "https://github.com/runhollow/hollow", "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.93.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"],
  ["npm", "https://www.npmjs.com/package/hollow-ai", "M1.763 0C.786 0 0 .786 0 1.763v20.474C0 23.214.786 24 1.763 24h20.474c.977 0 1.763-.786 1.763-1.763V1.763C24 .786 23.214 0 22.237 0zM5.13 5.323l13.837.019-.009 13.836h-3.464l.01-10.382h-3.456L12.04 19.17H5.113z"],
];

export function Social() {
  return (
    <div className="v2-social">
      {SOCIAL.map(([k, href, d]) => (
        <a key={k} href={href} target="_blank" rel="noopener noreferrer" aria-label={`Hollow on ${k}`} title={k}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden><path d={d} fill="currentColor" /></svg>
        </a>
      ))}
    </div>
  );
}

export function Foot() {
  return (
    <footer className="v2-foot">
      <div className="v2-wrap v2-foot-in">
        <div className="v2-foot-brand"><Device content={{ glyph: "eye" }} label="Hollow" size="s" /><p><Mark size={18} /> Hollow</p><Social /></div>
        <nav aria-label="Product"><b>Product</b><Link href="/chat">Chat</Link><Link href="/models">Models</Link><Link href="/app">Console</Link></nav>
        <nav aria-label="Trust"><b>Trust</b><Link href="/proof">Proof</Link><Link href="/status">Status</Link><Link href="/docs">Docs</Link></nav>
        <nav aria-label="Get"><b>Get</b><Link href="/#get">Install the app</Link><Link href="/#get">Terminal</Link></nav>
      </div>
      <p className="v2-wrap v2-foot-legal">Hollow · public beta. Things change and break; start with small amounts. Nothing here is financial advice.</p>
    </footer>
  );
}

export function V2({ fontClass }: { fontClass: string }) {
  const f = useFacts();
  useReveal();
  return (
    <div className={`v2 ${fontClass}`}>
      <Dock />
      <main>
        <Hero f={f} />
        <Edge />
        <Story f={f} />
        <Dark f={f} />
        <Edge />
        <Fit f={f} />
        <Why f={f} />
        <div className="v2-dusk" aria-hidden />
        <Rules />
        <div className="v2-dawn" aria-hidden />
        <Count f={f} />
        <Get />
        <Edge flip />
        <End />
      </main>
      <Foot />
    </div>
  );
}
