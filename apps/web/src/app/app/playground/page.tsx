"use client";
// Playground: any model behind the gateway, billed like an API call. Chat streams with stop; embeddings show the
// vector; media starts a job and shows the result here. Run shows the call, Code shows the same call as code.
// Guests get the free models on the daily trial. Nothing typed here is stored by Hollow.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { ChatView } from "@/components/chat-view";
import { Copy, Hash, Money, Panel } from "@/components/ui/bits";
import { toastError } from "@/components/ui/toast";
import { SignInDialog } from "@/components/wallet";
import { get, headers, post, toApiError } from "@/lib/api/client";
import type { Activity, CallReceipt, List, MediaJob, MediaJobCreated, Model, Outgoing } from "@/lib/api/types";
import { useChatStream, type Msg } from "@/lib/chat";
import { formatMicro, microFrom, perMillion, type ApiMoney } from "@/lib/money";
import { useInvalidate, useModels, useStatus } from "@/lib/queries";
import { useGuestTrial } from "@/lib/trial";
import { isDevModel, pickModel } from "@/lib/pick";

const KINDS = ["chat", "embedding", "image", "video", "audio"] as const;
const GROUP: Record<string, string> = { chat: "Chat", embedding: "Embeddings", image: "Image", video: "Video", audio: "Audio" };
const MEDIA_HIST = "hollow.media.jobs"; // shared with the media studio, so a job started here is listed there too
const small = { fontSize: "var(--step-micro)" } as const;
const base = () => (typeof window === "undefined" ? "https://hollow.example" : window.location.origin);

type Kind = Model["hollow"]["kind"];
type Params = { system: string; max: number; temp: number | null; seconds: number; n: number };
type Last = { kind: Kind; callId?: string; cost?: string; tokIn?: string; tokOut?: string; units?: string; ms?: number; leaf?: string | null; trial?: boolean; held?: string };

function body(m: Model, p: Params, msgs: Msg[], input: string) {
  if (m.hollow.kind === "chat") return { model: m.id, messages: [...(p.system ? [{ role: "system", content: p.system }] : []), ...msgs], max_tokens: p.max, ...(p.temp != null ? { temperature: p.temp } : {}) };
  if (m.hollow.kind === "embedding") return { model: m.id, input: input || "A sentence to embed." };
  return { model: m.id, prompt: input || "A lighthouse at dusk", ...(m.hollow.kind === "video" ? { seconds: p.seconds } : {}), ...(m.hollow.kind === "image" ? { n: p.n } : {}) };
}
const PATH: Record<Kind, string> = { chat: "/v1/chat/completions", embedding: "/v1/embeddings", image: "/v1/media/generations", video: "/v1/media/generations", audio: "/v1/media/generations" };

function code(lang: string, m: Model, b: Record<string, unknown>) {
  const url = `${base()}${PATH[m.hollow.kind]}`;
  const json = JSON.stringify(b, null, 2);
  if (lang === "curl") return `curl ${url} \\\n  -H "Authorization: Bearer $HOLLOW_KEY" -H "content-type: application/json" \\\n  -d '${JSON.stringify(b).replace(/'/g, "'\\''")}'`;
  if (lang === "python") {
    if (m.hollow.kind === "chat") return `import os\nfrom openai import OpenAI\nclient = OpenAI(base_url="${base()}/v1", api_key=os.environ["HOLLOW_KEY"])\nr = client.chat.completions.create(**${json.replace(/\bnull\b/g, "None").replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False")})\nprint(r.choices[0].message.content)`;
    if (m.hollow.kind === "embedding") return `import os\nfrom openai import OpenAI\nclient = OpenAI(base_url="${base()}/v1", api_key=os.environ["HOLLOW_KEY"])\nr = client.embeddings.create(**${json})\nprint(len(r.data[0].embedding))`;
    return `import os, requests\nr = requests.post("${url}", json=${json},\n  headers={"Authorization": f"Bearer {os.environ['HOLLOW_KEY']}"})\nprint(r.json())  # then poll r.json()["poll_url"]`;
  }
  return `const r = await fetch("${url}", {\n  method: "POST",\n  headers: { Authorization: \`Bearer \${process.env.HOLLOW_KEY}\`, "content-type": "application/json" },\n  body: JSON.stringify(${json.replace(/\n/g, "\n  ")}),\n});\nconsole.log(await r.json());`;
}

function Vector({ vec }: { vec: number[] }) {
  const norm = Math.sqrt(vec.reduce((a, x) => a + x * x, 0));
  const max = Math.max(1e-9, ...vec.slice(0, 96).map(Math.abs));
  return (
    <div className="grid gap-2">
      <p className="muted num" style={small}>{vec.length} dimensions · L2 norm {norm.toFixed(4)}</p>
      <div className="flex items-center gap-[2px]" style={{ height: 96 }} role="img" aria-label={`First ${Math.min(96, vec.length)} components of the vector`}>
        {vec.slice(0, 96).map((x, i) => <span key={i} style={{ flex: 1, height: `${(Math.abs(x) / max) * 48}%`, background: x < 0 ? "var(--fog-400)" : "var(--accent)", transform: x < 0 ? "translateY(50%)" : "translateY(-50%)" }} />)}
      </div>
      <pre className="code" style={{ maxHeight: 140, ...small }}>[{vec.slice(0, 24).map((x) => x.toFixed(4)).join(", ")}{vec.length > 24 ? ", …" : ""}]</pre>
    </div>
  );
}

export default function Playground() {
  const models = useModels();
  const status = useStatus();
  const inv = useInvalidate();
  const trial = useGuestTrial();
  const guest = trial.guest;
  const chat = useChatStream();

  const all = useMemo(() => (models.data?.data ?? []).filter((m) => m.hollow.tier === "anonymized"), [models.data]);
  const sealed = (models.data?.data ?? []).filter((m) => m.hollow.tier === "sealed").length;
  const [modelId, setModelId] = useState("");
  const [picked, setPicked] = useState(false);
  const m = all.find((x) => x.id === modelId) ?? pickModel(all);
  const kind = m?.hollow.kind ?? "chat";
  const live = m ? (status.data?.models.find((s) => s.id === m.id)?.available ?? m.hollow.available) : false;
  const locked = guest && !!m && !m.hollow.free_trial;
  const out = guest && trial.status?.started && trial.status.chat_left <= 0;

  const [tab, setTab] = useState<"run" | "code">("run");
  const [lang, setLang] = useState("curl");
  const [p, setP] = useState<Params>({ system: "", max: 512, temp: null, seconds: 5, n: 1 });
  const [input, setInput] = useState("");
  const [vec, setVec] = useState<number[] | null>(null);
  const [job, setJob] = useState<(MediaJob & { held: ApiMoney }) | null>(null);
  const [file, setFile] = useState<{ url: string; mime: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Last | null>(null);
  const [row, setRow] = useState<Activity | null>(null);
  const [outgoing, setOutgoing] = useState<Outgoing | null>(null);
  const [signIn, setSignIn] = useState(false);
  const [extra, setExtra] = useState(0n); // embeddings and media charged this session
  const counted = useRef(new Set<string>());
  const stopJob = useRef(false);

  // ?model= and ?q= from the console search and the model pages
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("q")) setInput(q.get("q")!);
    const want = q.get("model"); if (want) { setModelId(want); setPicked(true); }
    return () => { stopJob.current = true; };
  }, []);
  // once, when the list arrives: a guest starts on a free model
  useEffect(() => {
    if (picked || !guest || !all.length) return;
    setPicked(true);
    if (all.find((x) => x.id === modelId)?.hollow.free_trial) return;
    const free = all.find((x) => x.hollow.kind === "chat" && x.hollow.free_trial && x.hollow.available && !isDevModel(x));
    if (free) setModelId(free.id);
  }, [guest, all, modelId, picked]);
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url); }, [file]);

  function pick(id: string) {
    setModelId(id); setPicked(true); setVec(null); setJob(null); setFile(null);
    history.replaceState(null, "", `/app/playground?model=${encodeURIComponent(id)}`);
  }

  const history_: Msg[] = chat.turns.map(({ role, content }) => ({ role, content }));
  const draft: Msg[] = [...history_, ...(input.trim() ? [{ role: "user" as const, content: input.trim() }] : [])];
  const sessionCost = chat.turns.reduce((a, t) => a + BigInt(t.receipt?.cost_micro ?? 0), 0n) + extra;

  // What the host would receive for the chat being typed (the gateway builds it; nothing is sent upstream)
  useEffect(() => {
    if (kind !== "chat" || !m) { setOutgoing(null); return; }
    const t = setTimeout(() => {
      post<Outgoing>("/v1/outgoing", body(m, p, draft.length ? draft : [{ role: "user", content: "…" }], "")).then(setOutgoing, () => setOutgoing(null));
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m?.id, p.system, p.max, p.temp, input, chat.turns.length, chat.busy]);

  // When a chat turn settles, keep its receipt as "last run"
  const lastTurn = chat.turns.at(-1);
  useEffect(() => {
    if (chat.busy || !lastTurn || lastTurn.role !== "assistant" || !lastTurn.receipt) return;
    const r = lastTurn.receipt.receipt;
    setLast({ kind: "chat", callId: lastTurn.receipt.call_id, cost: lastTurn.receipt.cost_micro, tokIn: r?.tokIn ?? String(lastTurn.usage?.prompt ?? ""), tokOut: r?.tokOut ?? String(lastTurn.usage?.completion ?? ""), ms: lastTurn.ms, leaf: lastTurn.receipt.leaf, trial: lastTurn.trial });
  }, [chat.busy, lastTurn]);
  // ...and, signed in, the billing row behind it: what was held, the list price, the host
  useEffect(() => {
    setRow(null);
    if (!last?.callId || guest) return;
    let n = 0;
    const look = () => get<List<Activity>>("/api/me/activity?limit=20").then((a) => {
      const hit = a.data.find((c) => c.id === last.callId);
      if (hit && (hit.status !== "held" || n > 5)) {
        setRow(hit);
        if (last.kind !== "chat" && hit.status === "settled" && !counted.current.has(hit.id)) { counted.current.add(hit.id); setExtra((x) => x + BigInt(hit.cost_micro)); }
      } else if (n++ < 6) setTimeout(look, 1200);
    }, () => {});
    look();
  }, [last?.callId, guest]);

  async function run() {
    if (!m || busy || chat.busy || locked || out) return;
    const text = input.trim();
    if (kind === "chat" && !text) return;
    if (guest) { try { await trial.ensure(); } catch { return; } }
    if (kind === "chat") {
      setInput("");
      chat.send(m.id, draft, { system: p.system, max_tokens: p.max, temperature: p.temp ?? undefined, trial: guest })
        .then(() => inv(...(guest ? ["trial"] : ["balance", "activity", "usage"])));
      return;
    }
    setBusy(true);
    try {
      if (kind === "embedding") {
        const r = await post<{ data: { embedding: number[] }[]; usage?: { prompt_tokens: number }; hollow: CallReceipt }>("/v1/embeddings", body(m, p, [], text));
        setVec(r.data[0]!.embedding);
        setLast({ kind, callId: r.hollow.call_id, cost: r.hollow.cost_micro, tokIn: r.hollow.receipt?.tokIn ?? String(r.usage?.prompt_tokens ?? ""), leaf: r.hollow.leaf, trial: guest });
      } else {
        setFile(null);
        const t0 = performance.now();
        const r = await post<MediaJobCreated>("/v1/media/generations", body(m, p, [], text));
        try { const h = JSON.parse(localStorage.getItem(MEDIA_HIST) ?? "[]"); localStorage.setItem(MEDIA_HIST, JSON.stringify([{ id: r.id, model: m.id, prompt: text || "A lighthouse at dusk", at: new Date().toISOString(), held: r.held.micro }, ...h].slice(0, 30))); } catch { /* list is optional */ }
        let j: MediaJob = { id: r.id, model: m.id, kind, status: r.status, progress: 0, error: null, created_at: new Date().toISOString(), content_url: null, content_expires_at: null };
        setJob({ ...j, held: r.held });
        stopJob.current = false;
        while (["queued", "running"].includes(j.status) && !stopJob.current) {
          await new Promise((res) => setTimeout(res, 1200));
          j = await get<MediaJob>(`/v1/media/jobs/${r.id}`);
          setJob({ ...j, held: r.held });
        }
        if (j.status === "succeeded") {
          const c = await fetch(`/v1/media/jobs/${r.id}/content`, { credentials: "same-origin", headers: headers() });
          if (!c.ok) throw await toApiError(c);
          const b = await c.blob();
          setFile({ url: URL.createObjectURL(b), mime: b.type });
        }
        setLast({ kind, callId: r.call_id, held: r.held.micro, ms: Math.round(performance.now() - t0), trial: guest });
      }
      await inv(...(guest ? ["trial"] : ["balance", "activity", "usage"]));
    } catch (x) { toastError(x); } finally { setBusy(false); }
  }

  const running = busy || chat.busy;
  const req = m ? body(m, p, draft.length ? draft : [{ role: "user", content: "hello" }], input.trim()) : {};
  const charged = row ? row.cost_micro : last?.cost;
  const list = row?.list_cost_micro ?? null;
  const unitPrice = m?.hollow.price.per_unit;
  const units = kind === "video" ? p.seconds : kind === "image" ? p.n : 1;

  return (
    <>
      <PageTitle title="Playground" aside={
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1" role="tablist" aria-label="Mode">
            {(["run", "code"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`pill pill-sm ${tab === t ? "" : "pill-ghost"}`} onClick={() => setTab(t)}>{t === "run" ? "Run" : "Code"}</button>)}
          </div>
          {guest ? <span className="chip" data-tone="ok">free trial</span> : <span className="chip">this session <Money v={sessionCost} /></span>}
        </div>
      }>
        {guest ? "Free models run on your daily trial, no wallet needed." : "Runs bill your balance (or the org you act as) exactly like an API call, and each one carries its receipt."} Nothing you type here is stored by Hollow.
      </PageTitle>

      {guest && (
        <div className="panel panel-b flex flex-wrap items-center gap-x-4 gap-y-2" role="status" style={{ fontSize: "var(--step-small)" }}>
          <span className="dot" style={{ color: out ? "var(--warn)" : "var(--ok)" }} aria-hidden />
          <span className="min-w-0 flex-1">
            {trial.err ? <>The trial could not start: {trial.err} <button className="underline" onClick={trial.retry}>Try again</button></>
              : trial.status?.enabled === false ? "The free trial is off on this gateway. Sign in to use the playground."
              : trial.pow ? <>Preparing your free trial in this browser… <span className="muted num">{trial.pow.tried.toLocaleString()} tries</span></>
              : out ? "You used today's free prompts. Sign in to keep going, or come back tomorrow."
              : trial.status?.started ? <><b className="text-strong num">{trial.status.chat_left}</b> of {trial.status.chat_per_day} free prompts left today. Paid models need a wallet.</>
              : "Free models only. Your first prompt starts the trial."}
          </span>
          <button className="pill pill-sm pill-primary" onClick={() => setSignIn(true)}>Sign in</button>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-12 items-start">
        <section className="panel grid min-w-0 lg:col-span-8" style={{ gridTemplateRows: "auto 1fr auto", minHeight: "62vh" }} aria-label={m ? m.hollow.name : "Playground"}>
          <header className="panel-h flex-wrap gap-y-2">
            <div className="flex items-baseline gap-3 min-w-0 flex-wrap">
              <h2 className="text-strong truncate" style={{ fontSize: "var(--step-body)", fontWeight: 500 }}>{m?.hollow.name ?? "…"}</h2>
              {m && <span className="muted num" style={small}>{kind === "chat" || kind === "embedding" ? `${perMillion(m.hollow.price.input_per_1m ?? 0)} in${kind === "chat" ? ` · ${perMillion(m.hollow.price.output_per_1m ?? 0)} out` : ""} per 1M` : `${perMillion(unitPrice ?? 0)} per ${m.hollow.unit ?? "unit"}`}</span>}
            </div>
            <div className="flex items-center gap-2" style={small}>
              <span className="chip" data-tone={live ? "ok" : "warn"}><span className="dot" aria-hidden />{live ? "live" : "unavailable"}</span>
              {m && <Link href={`/app/models/${encodeURIComponent(m.id)}`} className="underline underline-offset-4 muted">Details</Link>}
            </div>
          </header>

          {tab === "code" ? (
            <div className="p-4 grid gap-3 content-start">
              <div className="flex flex-wrap items-center gap-2">
                {(["curl", "python", "js"] as const).map((l) => <button key={l} className={`pill pill-sm ${lang === l ? "" : "pill-ghost"}`} aria-pressed={lang === l} onClick={() => setLang(l)}>{l === "js" ? "JavaScript" : l === "python" ? "Python" : "curl"}</button>)}
                <span className="ml-auto"><Copy text={m ? code(lang, m, req) : ""} /></span>
              </div>
              <pre className="code" style={{ ...small, maxHeight: "52vh" }}>{m ? code(lang, m, req) : ""}</pre>
              <p className="muted" style={small}>The same call as the Run tab, with your conversation, system prompt and settings. Make a key on <Link href="/app/keys" className="underline underline-offset-4">API keys</Link>; the reply carries the same <code>hollow</code> receipt.</p>
            </div>
          ) : kind === "chat" ? (
            <div className="overflow-auto" style={{ maxHeight: "56vh" }}>
              <ChatView turns={chat.turns} busy={chat.busy} empty={live === false ? "This model has no host on this deployment right now. The Hollow Echo models always work." : `Send a message to ${m?.hollow.name ?? "the model"}. Stop mid-answer to pay only for what was delivered.`} />
            </div>
          ) : kind === "embedding" ? (
            <div className="p-4">{vec ? <Vector vec={vec} /> : <p className="muted">Type a sentence and run it to see its vector.</p>}</div>
          ) : (
            <div className="p-4 grid gap-3 content-start" aria-live="polite">
              {!job && <p className="muted">Describe what {m?.hollow.name} should make. The price is held when the job starts and settled when it finishes; a failed job is refunded.</p>}
              {job && (
                <div className="grid gap-2">
                  <div className="flex flex-wrap items-center gap-2" style={small}><span className="chip" data-tone={job.status === "succeeded" ? "ok" : job.status === "failed" ? "bad" : "warn"}>{job.status}</span><span className="muted num">job <Hash v={job.id} /> · held <Money v={job.held} /></span></div>
                  {["queued", "running"].includes(job.status) && <div style={{ height: 4, background: "var(--bg-sunk)" }} role="progressbar" aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><div style={{ height: 4, width: `${Math.max(4, job.progress)}%`, background: "var(--accent)", transition: "width var(--d-3)" }} /></div>}
                  {job.error && <p style={{ color: "var(--bad)" }}>{job.error}</p>}
                </div>
              )}
              {file && (
                <div className="grid gap-2">
                  {file.mime.startsWith("image/") ? <img src={file.url} alt={`Result from ${m?.hollow.name}`} className="max-h-[420px] w-auto justify-self-start" style={{ minWidth: 96, minHeight: 96, imageRendering: "pixelated", border: "1px solid var(--line)" }} />
                    : file.mime.startsWith("video/") ? <video src={file.url} controls className="max-h-[420px]" />
                    : file.mime.startsWith("audio/") ? <audio src={file.url} controls className="w-full" />
                    : null}
                  <div className="flex flex-wrap items-center gap-2"><a className="pill pill-sm" href={file.url} download={`hollow-${m?.id}`}>Save file</a><span className="muted" style={small}>Delivered once, then deleted from Hollow. It lives only in this tab now.</span></div>
                </div>
              )}
            </div>
          )}

          {tab === "run" && (
            <form className="rule-t p-3 grid gap-2" onSubmit={(e) => { e.preventDefault(); run(); }}>
              <label htmlFor="pg-input" className="sr-only">{kind === "chat" ? "Message" : kind === "embedding" ? "Text to embed" : "Prompt"}</label>
              <textarea id="pg-input" className="textarea" style={{ minHeight: 72 }} maxLength={kind === "chat" ? undefined : 4000} value={input} onChange={(e) => setInput(e.target.value)}
                placeholder={kind === "chat" ? "Write a message" : kind === "embedding" ? "A sentence to embed" : "Describe the result"}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); run(); } }} />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="muted mr-auto" style={small}>
                  {locked ? <>{m?.hollow.name} needs a wallet. Pick a free model or <button type="button" className="underline" onClick={() => setSignIn(true)}>sign in</button>.</>
                    : kind === "image" || kind === "video" || kind === "audio" ? `About ${formatMicro(BigInt(Math.round((unitPrice ?? 0) * units * 1e6)))} held for ${units} ${m?.hollow.unit ?? "unit"}${units === 1 ? "" : "s"}`
                    : "Enter to send, Shift+Enter for a new line"}
                </span>
                {kind === "chat" && chat.turns.length > 0 && !chat.busy && <button type="button" className="pill pill-sm pill-ghost" onClick={() => { chat.reset(); setLast(null); }}>Clear</button>}
                {chat.busy ? <button type="button" className="pill" onClick={chat.stop}>Stop</button>
                  : busy && kind !== "embedding" ? <button type="button" className="pill" onClick={() => { stopJob.current = true; }}>Stop watching</button>
                  : <button className="pill pill-primary" disabled={running || locked || !!out || !!trial.pow || (kind === "chat" && !input.trim())}>{trial.pow ? "Preparing…" : busy ? "Running…" : kind === "chat" ? "Send" : kind === "embedding" ? "Embed" : "Run"}</button>}
              </div>
            </form>
          )}
        </section>

        <aside className="grid gap-3 content-start min-w-0 lg:col-span-4">
          <Panel title="Settings">
            <div className="grid gap-4">
              <label className="field"><span className="field-label">Model</span>
                <select className="select" value={m?.id ?? ""} onChange={(e) => pick(e.target.value)} disabled={running}>
                  {KINDS.map((k) => {
                    const xs = all.filter((x) => x.hollow.kind === k);
                    if (!xs.length) return null;
                    return <optgroup key={k} label={GROUP[k]}>{xs.map((x) => <option key={x.id} value={x.id}>{x.hollow.name}{x.hollow.available ? "" : " (unavailable)"}</option>)}</optgroup>;
                  })}
                </select>
                {sealed > 0 && <span className="hint">{sealed} sealed model{sealed === 1 ? "" : "s"} run end-to-end encrypted on <Link href="/app/sealed" className="underline">Sealed</Link>.</span>}
              </label>
              {kind === "chat" && (
                <>
                  <label className="field"><span className="field-label">System prompt</span><textarea className="textarea" style={{ minHeight: 64 }} value={p.system} onChange={(e) => setP({ ...p, system: e.target.value })} placeholder="Optional" /></label>
                  <div className="field">
                    <span className="field-label flex justify-between"><label htmlFor="pg-temp">Temperature</label><span className="num text-strong">{p.temp == null ? "model default" : p.temp.toFixed(1)}</span></span>
                    <input id="pg-temp" type="range" min={0} max={2} step={0.1} value={p.temp ?? 1} onChange={(e) => setP({ ...p, temp: Number(e.target.value) })} style={{ width: "100%", accentColor: "var(--accent)" }} />
                    {p.temp != null && <button type="button" className="underline muted justify-self-start" style={small} onClick={() => setP({ ...p, temp: null })}>Use the model default</button>}
                  </div>
                  <label className="field"><span className="field-label">Max tokens</span><input className="input num" type="number" min={1} max={m?.hollow.context ?? 32000} value={p.max} onChange={(e) => setP({ ...p, max: Math.max(1, Number(e.target.value) || 1) })} />
                    <span className="hint">The hold is the worst case: your input plus all of these. The unused part comes back when the call settles.</span></label>
                </>
              )}
              {kind === "video" && <label className="field"><span className="field-label">Seconds</span><input className="input num" type="number" min={1} max={30} value={p.seconds} onChange={(e) => setP({ ...p, seconds: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} /></label>}
              {kind === "image" && <label className="field"><span className="field-label">Images</span><input className="input num" type="number" min={1} max={4} value={p.n} onChange={(e) => setP({ ...p, n: Math.min(4, Math.max(1, Number(e.target.value) || 1)) })} /></label>}
            </div>
          </Panel>

          {last && (
            <Panel title="Receipt" aside={<span className="muted" style={small}>last run</span>}>
              <dl className="grid m-0" style={{ fontSize: "var(--step-small)" }}>
                {[
                  ...(row ? [["Held", <Money key="h" v={row.held_micro ?? "0"} />]] : last.held ? [["Held", <Money key="h" v={last.held} />]] : []),
                  ...(charged != null ? [["Charged", last.trial ? <span key="c" style={{ color: "var(--ok)" }}>free trial</span> : <span key="c" className="text-strong"><Money v={charged} /></span>]] : last.kind !== "chat" && last.kind !== "embedding" ? [["Charged", <span key="c" className="muted">when the job settles</span>]] : []),
                  ...(list && !last.trial ? [["At list", <s key="l" className="muted"><Money v={list} /></s>], ["Saved", <span key="s" style={{ color: "var(--ok)" }}><Money v={microFrom(list) > microFrom(charged ?? "0") ? microFrom(list) - microFrom(charged ?? "0") : 0n} /></span>]] : []),
                  ...(last.tokIn ? [["Tokens", <span key="t" className="num">{Number(last.tokIn).toLocaleString()} in{last.tokOut ? ` · ${Number(last.tokOut).toLocaleString()} out` : ""}</span>]] : []),
                  ...(row?.provider ? [["Host", <span key="p">{row.provider}</span>]] : []),
                  ...(last.ms ? [["Took", <span key="m" className="num">{last.ms < 1000 ? `${last.ms} ms` : `${(last.ms / 1000).toFixed(2)} s`}</span>]] : []),
                ].map(([k, v]) => <div key={k as string} className="flex justify-between gap-3 rule-b py-2"><dt className="muted">{k}</dt><dd className="m-0 num">{v}</dd></div>)}
              </dl>
              {last.callId && !last.trial && <p className="mt-3" style={small}><Link href={`/app/logs?call=${last.callId}`} className="underline underline-offset-4">Open the receipt</Link> <span className="muted">and check it against the chain{last.leaf ? "" : " once the epoch is anchored"}.</span></p>}
              {last.trial && <p className="muted mt-3" style={small}>Trial calls are paid by Hollow and carry no receipt.</p>}
            </Panel>
          )}

          {kind === "chat" && tab === "run" && (
            <Panel title="What the host sees">
              {outgoing ? (
                <div className="grid gap-2">
                  <p style={small}><span className="muted">to</span> <code className="break-all">{outgoing.request.url}</code></p>
                  <pre className="code" style={{ maxHeight: 220, ...small }}>{JSON.stringify(outgoing.request.body, null, 2)}</pre>
                  <p className="muted" style={small}>Never sent: {outgoing.not_sent.join(", ")}</p>
                </div>
              ) : <p className="muted" style={small}>Pick a model with a host to preview the exact request.</p>}
            </Panel>
          )}
        </aside>
      </div>
      <SignInDialog open={signIn} onOpenChange={setSignIn} />
    </>
  );
}
