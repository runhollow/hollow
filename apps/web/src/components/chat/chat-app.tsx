"use client";
// /chat: talk to a model, or make an image, clip or track, with no wallet. A guest gets a trial cookie by solving a
// small proof-of-work in the background, then uses the models the operator marked free. A wallet is asked for only
// when the guest picks a paid model or the day's free prompts run out. After sign-in the same screen bills the
// account. History stays in this browser (IndexedDB); a temporary chat is never written there.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { get, headers, post, toApiError, type ApiError } from "@/lib/api/client";
import { useChatStream, type Msg, type Turn } from "@/lib/chat";
import { deleteChat, listChats, newChatId, saveChat, titleOf, type StoredChat } from "@/lib/chat-store";
import { useBalance, useInvalidate, useMe, useModels, useTrialStatus } from "@/lib/queries";
import type { MediaJob, MediaJobCreated, Model } from "@/lib/api/types";
import { startTrial, type PowProgress } from "@/lib/trial";
import { Icon, type IconName } from "../app/icons";
import { BetaTag, Mark, Wordmark } from "../brand";
import { Money, short } from "../ui/bits";
import { SignInDialog } from "../wallet";
import { GlowGrid } from "../scout/glow";

type Mode = "text" | "image" | "video" | "audio";
type MediaRef = { id: string; kind: string; model: string; prompt: string };
// by: who answered (a media model's name on a failed job); failed: the media model to retry with
type ChatTurn = Turn & { media?: MediaRef; by?: string; failed?: { modelId: string } };

const MODEL_KEY = "hollow.chat.model";
const MEDIA_KEY = "hollow.chat.media";
const MODE_KEY = "hollow.chat.mode";
const SYS_KEY = "hollow.chat.system";
const SIDE_KEY = "hollow.chat.side";
const MODES: { k: Mode; label: string; icon: IconName; kind: Model["hollow"]["kind"] }[] = [
  { k: "text", label: "Text", icon: "text", kind: "chat" },
  { k: "image", label: "Image", icon: "image", kind: "image" },
  { k: "video", label: "Video", icon: "video", kind: "video" },
  { k: "audio", label: "Music", icon: "music", kind: "audio" },
];
const CARDS: { k: Mode; title: string; prompt: string }[] = [
  { k: "text", title: "Text", prompt: "How a Merkle proof shows one receipt belongs to a root, like I'm twelve." },
  { k: "image", title: "Image", prompt: "A lighthouse on a basalt cliff at dusk, soft fog over the water, film grain." },
  { k: "video", title: "Video", prompt: "Slow push through a foggy pine forest just before sunrise." },
  { k: "audio", title: "Music", prompt: "Warm lo-fi loop with soft keys, brushed drums and vinyl crackle." },
];
const PLACEHOLDER: Record<Mode, string> = { text: "Ask anything", image: "Describe a picture", video: "Describe a short clip", audio: "Describe a track" };
const TEXT_FILES = ".txt,.md,.csv,.json,.yaml,.yml,.xml,.html,.css,.js,.ts,.tsx,.jsx,.py,.go,.rs,.sol,.sql,.log";
const MAX_FILE = 200_000;

const perM = (n?: number) => (n === undefined ? "–" : `$${n < 1 ? n.toFixed(2) : n.toFixed(n % 1 ? 2 : 0)}`);
const priceOf = (m: Model) => m.hollow.price.output_per_1m ?? m.hollow.price.per_unit ?? 0;
const cheapest = (ms: Model[]) => [...ms].sort((a, b) => priceOf(a) - priceOf(b))[0];
const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export function ChatApp() {
  const me = useMe();
  const port = useRef<HTMLSpanElement>(null); // the mark the empty-state grid sends its pulses into
  const signedIn = !!me.data;
  const authKnown = !me.isPending;
  const trial = useTrialStatus();
  const models = useModels();
  const inv = useInvalidate();
  const chat = useChatStream();
  const turns = chat.turns as ChatTurn[];

  /* ── mode and models ── */
  const [mode, setModeState] = useState<Mode>("text");
  useEffect(() => { const m = localStorage.getItem(MODE_KEY) as Mode | null; if (m && MODES.some((x) => x.k === m)) setModeState(m); }, []);
  const setMode = (m: Mode) => { setModeState(m); localStorage.setItem(MODE_KEY, m); setTimeout(() => box.current?.focus(), 0); };
  const kindOf = MODES.find((x) => x.k === mode)!.kind;

  const all = useMemo(() => models.data?.data ?? [], [models.data]);
  const chatModels = useMemo(() => all.filter((m) => m.hollow.kind === "chat" && m.hollow.tier === "anonymized"), [all]);
  const byKind = useCallback((k: Model["hollow"]["kind"]) => all.filter((m) => m.hollow.kind === k && !m.id.startsWith("hollow-")), [all]);
  const usable = useCallback((m: Model) => m.hollow.available && (signedIn || m.hollow.free_trial), [signedIn]);

  const [modelId, setModelId] = useState<string>("");
  const [mediaIds, setMediaIds] = useState<Partial<Record<Mode, string>>>({});
  useEffect(() => {
    setModelId(localStorage.getItem(MODEL_KEY) ?? "");
    try { setMediaIds(JSON.parse(localStorage.getItem(MEDIA_KEY) ?? "{}")); } catch { /* keep empty */ }
  }, []);
  const model = chatModels.find((m) => m.id === modelId);
  // first visit, or the saved pick is gone or offline: take the cheapest model this caller can use
  useEffect(() => {
    if (!chatModels.length || !authKnown) return;
    if (!model || !model.hollow.available) {
      const real = chatModels.filter((m) => !m.id.startsWith("hollow-"));
      const pick = cheapest(real.filter(usable)) ?? cheapest(chatModels.filter(usable)) ?? chatModels.find((m) => m.hollow.available) ?? chatModels[0]!;
      if (pick.id !== modelId) setModelId(pick.id);
    }
  }, [chatModels, model, modelId, usable, authKnown]);
  const mediaList = mode === "text" ? [] : byKind(kindOf);
  const mediaModel = mediaList.find((m) => m.id === mediaIds[mode]) ?? cheapest(mediaList.filter(usable)) ?? mediaList.find((m) => m.hollow.available) ?? mediaList[0];
  const current = mode === "text" ? model : mediaModel;
  const choose = (id: string) => {
    if (mode === "text") { setModelId(id); localStorage.setItem(MODEL_KEY, id); return; }
    const next = { ...mediaIds, [mode]: id };
    setMediaIds(next); localStorage.setItem(MEDIA_KEY, JSON.stringify(next));
  };
  const listFor = (k: Model["hollow"]["kind"]) => (k === "chat" ? chatModels : byKind(k));

  /* ── the trial: start it in the background as soon as we know this is a guest ── */
  const [pow, setPow] = useState<PowProgress | null>(null);
  const [trialErr, setTrialErr] = useState<string | null>(null);
  const trialRun = useRef<Promise<void> | null>(null);
  const t = trial.data;
  const trialFailed = useRef(false); // no auto-restart after a failure; the retry button is explicit
  const started = !!t?.started;
  const ensureTrial = useCallback(() => {
    if (started) return Promise.resolve(); // keep the cookie we have: a new one would be a new identity
    if (trialRun.current) return trialRun.current;
    const run = startTrial(setPow);
    trialRun.current = run.done
      .then(() => inv("trial"))
      .then(() => setPow(null))
      .catch((e: Error) => { setTrialErr(e.message); setPow(null); trialRun.current = null; trialFailed.current = true; throw e; });
    return trialRun.current;
  }, [inv, started]);
  useEffect(() => {
    if (authKnown && !signedIn && t?.enabled && !t.started && !trialFailed.current) ensureTrial().catch(() => {});
  }, [authKnown, signedIn, t?.enabled, t?.started, ensureTrial]);

  /* ── composer state (declared early: history actions reset it) ── */
  const [text, setText] = useState("");
  const [signIn, setSignIn] = useState(false);
  const [side, setSide] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [sys, setSys] = useState("");
  const [sysOpen, setSysOpen] = useState(false);
  const [files, setFiles] = useState<{ name: string; text: string }[]>([]);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState(false);
  const fileIn = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);

  /* ── history ── */
  const [chats, setChats] = useState<StoredChat[]>([]);
  const [cur, setCur] = useState<string>(() => newChatId());
  const [temporary, setTemporary] = useState(false);
  const [q, setQ] = useState("");
  const dirty = useRef(false);
  const reload = useCallback(() => listChats().then(setChats).catch(() => {}), []);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (chat.busy || !dirty.current || !turns.length) return;
    dirty.current = false;
    if (temporary) return;
    const first = turns.find((x) => x.role === "user")?.content ?? "";
    saveChat({ id: cur, title: titleOf(first), model: modelId, turns, updatedAt: Date.now() }).then(reload).catch(() => {});
  }, [chat.busy, turns, cur, modelId, reload, temporary]);

  const open = (c: StoredChat) => { if (chat.busy) return; setTemporary(false); setCur(c.id); chat.setTurns(c.turns); if (chatModels.some((m) => m.id === c.model)) setModelId(c.model); setSide(false); };
  const { busy, reset } = chat;
  const fresh = useCallback(() => { if (busy) return; setCur(newChatId()); reset(); setSide(false); setFiles([]); setTimeout(() => box.current?.focus(), 0); }, [busy, reset]);
  // /chat?c=<id>: open a chat started elsewhere (the landing page's hero box); /chat?q=: prefill the box. Then drop the param.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const q = params.get("q");
    if (q) { setText(q); window.history.replaceState(null, "", location.pathname); setTimeout(() => box.current?.focus(), 0); }
    const id = params.get("c");
    if (!id) return;
    listChats().then((list) => {
      const c = list.find((x) => x.id === id);
      if (c) { setCur(c.id); chat.setTurns(c.turns); setModelId(c.model); }
      window.history.replaceState(null, "", location.pathname);
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const remove = async (id: string) => { await deleteChat(id); if (id === cur) fresh(); reload(); };
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return chats;
    return chats.filter((c) => c.title.toLowerCase().includes(s) || c.turns.some((x) => x.content.toLowerCase().includes(s)));
  }, [chats, q]);
  const toggleTemporary = () => {
    if (chat.busy) return;
    const next = !temporary;
    setTemporary(next);
    // turning it on starts a clean, unsaved chat; turning it off keeps what is on screen unsaved too
    if (next) { setCur(newChatId()); chat.reset(); }
  };

  /* ── sidebar, instructions, files ── */
  useEffect(() => { setHidden(localStorage.getItem(SIDE_KEY) === "hidden"); setSys(localStorage.getItem(SYS_KEY) ?? ""); }, []);
  const hide = (v: boolean) => { setHidden(v); localStorage.setItem(SIDE_KEY, v ? "hidden" : "shown"); };
  const saveSys = (v: string) => { setSys(v); if (v.trim()) localStorage.setItem(SYS_KEY, v); else localStorage.removeItem(SYS_KEY); };
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [turns]);

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    setFileErr(null);
    const next = [...files];
    for (const f of [...list].slice(0, 4 - files.length)) {
      if (f.size > MAX_FILE) { setFileErr(`${f.name} is over 200 KB.`); continue; }
      const body = await f.text();
      if (body.slice(0, 2000).includes("\u0000")) { setFileErr(`${f.name} isn't a text file.`); continue; }
      next.push({ name: f.name, text: body });
    }
    setFiles(next);
    if (fileIn.current) fileIn.current.value = "";
  };

  // keyboard: ⌘/Ctrl+K searches chats, ⌘/Ctrl+Shift+O starts a new one
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") { e.preventDefault(); setHidden(false); setSide(true); setTimeout(() => search.current?.focus(), 0); }
      if (k === "o" && e.shiftKey) { e.preventDefault(); fresh(); }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, [fresh]);

  const locked = !!current && !signedIn && !current.hollow.free_trial;
  const outOfFree = !signedIn && !!t?.started && (mode === "text" ? t.chat_left <= 0 : t.media_left <= 0);

  const sendText = async (msg: string) => {
    if (!model) return;
    const content = files.length ? `${msg}\n\n${files.map((f) => `<file name="${f.name}">\n${f.text}\n</file>`).join("\n\n")}` : msg;
    const history: Msg[] = [...turns.filter((x) => !x.error && x.content && !x.media).map(({ role, content: c }) => ({ role, content: c })), { role: "user", content }];
    const onScreen: Turn[] = [...turns, { role: "user", content: files.length ? `${msg}\n\n📎 ${files.map((f) => f.name).join(", ")}` : msg }];
    setFiles([]);
    dirty.current = true;
    await chat.send(model.id, history, { max_tokens: 1024, trial: !signedIn, system: sys.trim() || undefined, turns: onScreen });
    inv(signedIn ? "balance" : "trial");
  };

  const sendMedia = async (prompt: string, m: Model | undefined = mediaModel, base: ChatTurn[] = turns) => {
    if (!m) return;
    const user: ChatTurn = { role: "user", content: prompt };
    dirty.current = true;
    try {
      const r = await post<MediaJobCreated>("/v1/media/generations", { model: m.id, prompt, ...(m.hollow.kind === "image" ? { n: 1 } : {}), ...(m.hollow.kind === "video" ? { seconds: 4 } : {}) });
      chat.setTurns([...base, user, { role: "assistant", content: "", trial: !signedIn, media: { id: r.id, kind: m.hollow.kind, model: m.hollow.name, prompt } } as ChatTurn]);
    } catch (e) {
      const err = e as ApiError;
      chat.setTurns([...base, user, { role: "assistant", content: "", error: err.message, errorCode: err.code, by: m.hollow.name, failed: { modelId: m.id } } as ChatTurn]);
    }
    inv(signedIn ? "balance" : "trial");
  };

  const send = async (content = text, as: Mode = mode) => {
    const msg = content.trim();
    const target = as === "text" ? model : as === mode ? mediaModel : cheapest(listFor(MODES.find((x) => x.k === as)!.kind).filter(usable));
    if (!msg || chat.busy || !target) return;
    if ((!signedIn && !target.hollow.free_trial) || outOfFree) { setSignIn(true); return; }
    setText("");
    if (!signedIn && !t?.started) {
      try { await ensureTrial(); } catch { setText(msg); return; }
    }
    if (as === "text") await sendText(msg); else await sendMedia(msg);
  };

  // ask the last question again: drop that reply (and anything after it) and send the same user turn
  const retry = async (i: number) => {
    if (chat.busy) return;
    let u = -1;
    for (let j = i - 1; j >= 0; j--) if (turns[j]!.role === "user") { u = j; break; }
    if (u < 0) return;
    const before = turns.slice(0, u);
    const failed = turns[i]!.failed;
    if (failed) { await sendMedia(turns[u]!.content, all.find((x) => x.id === failed.modelId), before); return; }
    if (!model) return;
    const history: Msg[] = [...before.filter((x) => !x.error && x.content && !x.media).map(({ role, content }) => ({ role, content })), { role: "user", content: turns[u]!.content }];
    dirty.current = true;
    await chat.send(model.id, history, { max_tokens: 1024, trial: !signedIn, system: sys.trim() || undefined, turns: [...before, turns[u]!] });
    inv(signedIn ? "balance" : "trial");
  };

  const last = turns.at(-1);
  const needWallet = last?.errorCode === "trial_exhausted" || last?.errorCode === "unauthenticated" || last?.errorCode === "payment_required";

  /* ── what the composer says about cost ── */
  const left = mode === "text" ? t?.chat_left : t?.media_left;
  const costLine = !current ? "" : signedIn
    ? mode === "text" ? `${perM(current.hollow.price.input_per_1m)} in · ${perM(current.hollow.price.output_per_1m)} out / 1M` : `${perM(current.hollow.price.per_unit)} per ${current.hollow.unit ?? "unit"}`
    : current.hollow.free_trial ? (t?.started ? `Free · ${left} left today` : pow ? "Free · preparing your trial…" : "Free")
    : "Needs a wallet";
  const [mod, setMod] = useState("Ctrl ");
  useEffect(() => { if (isMac()) setMod("⌘"); }, []);
  const pickList = mode === "text" ? chatModels : mediaList;
  const modeLabel = MODES.find((m) => m.k === mode)!.label;

  return (
    <div data-theme="scout" data-ui className={`chat-app ${hidden ? "side-hidden" : ""}`}>
      <aside className={`chat-side ${side ? "open" : ""}`} aria-label="Chats">
        <div className="chat-side-head">
          <Link href="/" aria-label="Hollow home" className="chat-brand"><Wordmark /><em>chat</em><BetaTag /></Link>
          <button className="chat-ib chat-m" onClick={() => setSide(false)} aria-label="Close chats"><Icon name="close" /></button>
          <button className="chat-ib chat-d" onClick={() => hide(true)} aria-label="Hide sidebar" title="Hide sidebar"><Icon name="fold" /></button>
        </div>
        <label className="chat-search">
          <Icon name="search" />
          <span className="sr-only">Search chats</span>
          <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" onKeyDown={(e) => e.key === "Escape" && setQ("")} />
          <kbd>{mod}K</kbd>
        </label>
        <button className="chat-new" onClick={fresh} disabled={chat.busy}><Icon name="plus" /><span>New chat</span><kbd>{mod === "⌘" ? "⇧⌘O" : "Ctrl⇧O"}</kbd></button>
        <div className="chat-modes" role="tablist" aria-label="What to make">
          {MODES.map((m) => {
            const open = listFor(m.kind).some(usable);
            return (
              <button key={m.k} role="tab" aria-selected={mode === m.k} onClick={() => setMode(m.k)} data-locked={!open || undefined} title={open ? m.label : `${m.label}: no model open to you right now`}>
                <Icon name={m.icon} size={18} /><span>{m.label}</span>
              </button>
            );
          })}
        </div>
        <nav className="chat-list" aria-label="Your chats">
          {chats.length === 0 ? (
            <p className="chat-note">Chats you start stay in this browser only. Hollow&apos;s servers never store them.</p>
          ) : shown.length === 0 ? (
            <p className="chat-note">No chat matches “{q}”.</p>
          ) : shown.map((c) => (
            <div key={c.id} className="chat-item" aria-current={c.id === cur ? "true" : undefined}>
              <button onClick={() => open(c)} title={c.title}>{c.title}</button>
              <button className="x" onClick={() => remove(c.id)} aria-label={`Delete ${c.title}`}><Icon name="close" size={12} /></button>
            </div>
          ))}
        </nav>
        <Purse signedIn={signedIn} pow={pow} trialErr={trialErr} onConnect={() => setSignIn(true)} onRetry={() => { setTrialErr(null); trialFailed.current = false; ensureTrial().catch(() => {}); }} />
        <Link href="/app" className="chat-console"><span><Icon name="dashboard" /> Hollow console</span><small>Keys, usage and every model, for builders.</small><i>Open ↗</i></Link>
        <div className="chat-who">
          {signedIn ? (
            <>
              <div className="min-w-0"><p className="text-strong">Signed in</p><p className="muted num truncate" style={{ fontSize: "var(--step-micro)" }}>{short(me.data!.wallets[0]?.address ?? me.data!.id, 6, 4)}</p></div>
              <Link href="/app" className="pill pill-sm">App</Link>
            </>
          ) : (
            <>
              <div className="min-w-0"><p className="text-strong">Guest</p><p className="muted" style={{ fontSize: "var(--step-micro)" }}>No wallet connected</p></div>
              <button className="pill pill-sm" onClick={() => setSignIn(true)}>Connect</button>
            </>
          )}
        </div>
      </aside>

      <section className="chat-main" aria-label="Conversation">
        <header className="chat-top">
          <button className="chat-ib chat-m" onClick={() => setSide(true)} aria-expanded={side} aria-label="Open chats"><Icon name="chat" /></button>
          {hidden && <button className="chat-ib chat-d" onClick={() => hide(false)} aria-label="Show sidebar" title="Show sidebar"><Icon name="unfold" /></button>}
          <label className="chat-model">
            <span className="sr-only">Model</span>
            <Icon name={MODES.find((m) => m.k === mode)!.icon} />
            <select className="select" value={current?.id ?? ""} onChange={(e) => choose(e.target.value)} disabled={!pickList.length || chat.busy}>
              {!pickList.length && <option value="">No {modeLabel.toLowerCase()} model yet</option>}
              {pickList.map((m) => <option key={m.id} value={m.id} disabled={!m.hollow.available}>{m.hollow.name}{m.hollow.available ? "" : " (offline)"}</option>)}
            </select>
          </label>
          <div className="chat-pop-wrap chat-privacy">
            <button className="chat-chip" onClick={() => setPrivacy(!privacy)} aria-expanded={privacy} aria-haspopup="menu"><Icon name="shield" /><span>Privacy</span><b>Anonymized</b><Icon name="chevron" size={12} /></button>
            {privacy && (
              <div className="chat-pop" role="menu" onMouseLeave={() => setPrivacy(false)}>
                <div className="chat-pop-row" role="menuitemradio" aria-checked="true"><b>Anonymized</b><span>The host gets the prompt on a pooled Hollow key: no IP, key, wallet or user field.</span><i>On</i></div>
                <Link className="chat-pop-row" role="menuitemradio" aria-checked="false" href="/app/sealed"><b>Sealed</b><span>Encrypted in this browser to an attested enclave. The gateway sees only ciphertext.</span><i>Open →</i></Link>
                <Link className="chat-pop-foot" href="/#preview">See exactly what leaves →</Link>
              </div>
            )}
          </div>
          <button className="chat-chip chat-temp ml-auto" role="switch" aria-checked={temporary} onClick={toggleTemporary} title="A temporary chat is never saved in this browser">
            <Icon name="clock" /><span>Temporary</span><i aria-hidden />
          </button>
        </header>
        {temporary && <p className="chat-banner"><Icon name="clock" size={14} /> Temporary chat. Nothing here is saved, not even in this browser. Close the tab and it&apos;s gone.</p>}

        <div className="chat-scroll">
          {turns.length === 0 && <GlowGrid target={port} className="chat-field" />}
          {turns.length === 0 ? (
            <div className="chat-empty">
              <span ref={port} className="chat-port"><Mark size={30} /></span>
              <h1 className="display display-2"><span className="line">Ask any model.</span><span className="line">Stay nameless.</span></h1>
              <p className="muted" style={{ maxWidth: "54ch" }}>
                {signedIn ? "Chat, images, clips and tracks on one balance, each with a receipt." : "Chat, images, clips and tracks with no wallet. Your browser solves a small puzzle once, then you get free prompts every day."} Your IP, key and wallet are stripped before a model sees a word.
              </p>
              <div className="chat-cards">
                {CARDS.map((c) => {
                  const kind = MODES.find((m) => m.k === c.k)!.kind;
                  const list = listFor(kind);
                  const ok = list.some(usable);
                  const any = list.some((m) => m.hollow.available);
                  return (
                    <button key={c.k} className="chat-card" data-k={c.k} disabled={chat.busy || !any}
                      onClick={() => { setMode(c.k); if (!ok) { setSignIn(true); return; } send(c.prompt, c.k); }}>
                      <CardArt k={c.k} />
                      <b>{c.title}</b>
                      <span>{c.prompt}</span>
                      {!any ? <em>Not connected</em> : !ok && <em>Wallet</em>}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <ol className="chat-turns" aria-live="polite" aria-busy={chat.busy}>
              {turns.map((x, i) => (
                <TurnView key={i} t={x} who={x.role === "user" ? "You" : x.media?.model ?? x.by ?? model?.hollow.name ?? "Model"}
                  live={chat.busy && i === turns.length - 1} onRetry={!x.media && x.role === "assistant" && !chat.busy ? () => retry(i) : undefined} />
              ))}
            </ol>
          )}
          {needWallet && !signedIn && (
            <div className="chat-wall" role="alert">
              <p className="text-strong">{last?.errorCode === "trial_exhausted" ? "That's today's free prompts." : "This model needs a wallet."}</p>
              <p className="muted">{last?.errorCode === "trial_exhausted" ? `They come back at ${t ? new Date(t.resets_at.replace("T24:00:00Z", "T23:59:59Z")).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "midnight UTC"}. Or sign in with a wallet, deposit USDC and keep going on any model.` : "Sign in with a wallet and deposit USDC, or switch to a free model."}</p>
              <div className="flex gap-2 flex-wrap"><button className="pill pill-sm pill-primary" onClick={() => setSignIn(true)}>Connect wallet</button><Link className="pill pill-sm" href="/models">See prices</Link></div>
            </div>
          )}
          <div ref={end} />
        </div>

        <form className="chat-compose" onSubmit={(e) => { e.preventDefault(); send(); }}
          onDragOver={(e) => { if (mode === "text") e.preventDefault(); }} onDrop={(e) => { if (mode !== "text") return; e.preventDefault(); addFiles(e.dataTransfer.files); }}>
          {files.length > 0 && (
            <ul className="chat-files">
              {files.map((f) => <li key={f.name}><Icon name="clip" size={12} />{f.name}<span className="num">{Math.max(1, Math.ceil(f.text.length / 1000))} KB</span><button type="button" onClick={() => setFiles(files.filter((x) => x !== f))} aria-label={`Remove ${f.name}`}><Icon name="close" size={11} /></button></li>)}
            </ul>
          )}
          <span className="chat-caret" aria-hidden>›</span>
          <label htmlFor="chat-msg" className="sr-only">Message</label>
          <textarea
            id="chat-msg" ref={box} rows={1} value={text} placeholder={locked ? "Connect a wallet to use this model" : PLACEHOLDER[mode]}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          />
          {(fileErr || (current && !current.hollow.available)) && <p className="chat-warn" role="status">{fileErr ?? `${current!.hollow.name} is offline right now. Pick another model.`}</p>}
          <div className="chat-compose-bar">
            <div className="chat-tools">
              <div className="chat-seg" role="radiogroup" aria-label="Mode">
                {MODES.map((m) => <button key={m.k} type="button" role="radio" aria-checked={mode === m.k} onClick={() => setMode(m.k)} title={m.label} aria-label={m.label}><Icon name={m.icon} />{mode === m.k && <span>{m.label}</span>}</button>)}
              </div>
              <button type="button" className="chat-tool" onClick={() => fileIn.current?.click()} disabled={mode !== "text" || files.length >= 4} title={mode === "text" ? "Add text files (up to 4, 200 KB each)" : "Files work in text mode"} aria-label="Add text files"><Icon name="plus" /></button>
              <input ref={fileIn} type="file" accept={TEXT_FILES} multiple hidden onChange={(e) => addFiles(e.target.files)} />
              <div className="chat-pop-wrap">
                <button type="button" className="chat-tool chat-tool-l" data-on={!!sys.trim()} onClick={() => setSysOpen(!sysOpen)} aria-expanded={sysOpen} disabled={mode !== "text"} title="Instructions every reply follows"><Icon name="spark" /><span>Instructions</span></button>
                {sysOpen && (
                  <div className="chat-pop chat-pop-up">
                    <label className="field">
                      <span className="field-label">Instructions for every reply</span>
                      <textarea className="textarea" value={sys} onChange={(e) => saveSys(e.target.value)} placeholder="e.g. Answer in Indonesian. Keep it under five sentences." autoFocus />
                    </label>
                    <div className="flex justify-between items-center gap-2">
                      <span className="muted" style={{ fontSize: "var(--step-micro)" }}>Kept in this browser. Sent as a system message.</span>
                      <div className="flex gap-2">{sys && <button type="button" className="pill pill-sm pill-ghost" onClick={() => saveSys("")}>Clear</button>}<button type="button" className="pill pill-sm" onClick={() => setSysOpen(false)}>Done</button></div>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <p className="num chat-cost" style={{ color: locked ? "var(--warn)" : undefined }}>{costLine}</p>
            {chat.busy ? <button type="button" className="pill pill-sm" onClick={chat.stop}>Stop</button>
              : locked || outOfFree ? <button type="button" className="pill pill-sm pill-primary" onClick={() => setSignIn(true)}>Connect wallet</button>
              : <button className="pill pill-sm pill-primary chat-send" disabled={!text.trim() || !current || !current.hollow.available}>Send <kbd>↵</kbd></button>}
          </div>
        </form>
      </section>
      {side && <button className="chat-scrim lg:hidden" aria-label="Close chats" onClick={() => setSide(false)} />}
      <SignInDialog open={signIn} onOpenChange={(o) => { setSignIn(o); if (!o) inv("me", "balance"); }} />
    </div>
  );
}

function CardArt({ k }: { k: Mode }) {
  const art: Record<Mode, ReactNode> = {
    text: <><rect x="10" y="12" width="70" height="6" /><rect x="10" y="24" width="52" height="6" /><rect x="10" y="36" width="62" height="6" /></>,
    image: <><path d="M6 50 30 26 46 40 58 30 84 50Z" /><circle cx="68" cy="16" r="6" /></>,
    video: <><rect x="8" y="12" width="20" height="32" /><rect x="34" y="12" width="20" height="32" /><rect x="60" y="12" width="20" height="32" /></>,
    audio: <>{[18, 30, 12, 36, 24, 40, 16, 28, 34, 20].map((hh, i) => <rect key={i} x={8 + i * 8} y={50 - hh} width="4" height={hh} />)}</>,
  };
  return <svg className="chat-card-art" viewBox="0 0 90 56" aria-hidden>{art[k]}</svg>;
}

function TurnView({ t, live, who, onRetry }: { t: ChatTurn; live: boolean; who: string; onRetry?: () => void }) {
  const mine = t.role === "user";
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(t.content).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); });
  return (
    <li className={`chat-turn ${mine ? "mine" : ""}`}>
      <span className="chat-who-tag">{who}</span>
      {t.media ? <MediaView m={t.media} /> : (
        <div className="bubble">
          {t.content}
          {live && <span className="caret" aria-hidden />}
          {!t.content && !live && !t.error && <span className="muted">(no text)</span>}
        </div>
      )}
      {t.error && !/trial_exhausted|unauthenticated|payment_required/.test(t.errorCode ?? "") && <p role="alert" style={{ color: "var(--bad)", fontSize: "var(--step-small)" }}>{t.error}</p>}
      {!mine && !live && (
        <div className="chat-meta num">
          {t.stopped && <span>stopped · billed for what was delivered</span>}
          {t.usage && <span>{t.usage.prompt} in · {t.usage.completion} out</span>}
          {t.receipt && <span>{t.trial ? "free trial" : <>cost <Money v={t.receipt.cost_micro} /></>}</span>}
          {t.ms !== undefined && <span>{(t.ms / 1000).toFixed(1)}s</span>}
          {t.receipt?.leaf && <span title={t.receipt.leaf}>leaf {short(t.receipt.leaf, 8, 4)}</span>}
          {!t.trial && t.receipt?.call_id && <Link href={`/app/logs?call=${t.receipt.call_id}`} className="underline">receipt</Link>}
          {!t.media && t.content && <button type="button" className="chat-act" onClick={copy}><Icon name="copy" size={13} />{copied ? "Copied" : "Copy"}</button>}
          {onRetry && <button type="button" className="chat-act" onClick={onRetry}><Icon name="retry" size={13} />Retry</button>}
        </div>
      )}
    </li>
  );
}

/** A media job inside the conversation: follows progress, then fetches the single-use result into this tab. */
function MediaView({ m }: { m: MediaRef }) {
  const [job, setJob] = useState<MediaJob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [mime, setMime] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const fetched = useRef(false);
  useEffect(() => {
    let es: EventSource | null = null;
    get<MediaJob>(`/v1/media/jobs/${m.id}`).then((x) => {
      setJob(x);
      if (["queued", "running"].includes(x.status)) {
        es = new EventSource(`/v1/media/jobs/${m.id}/events`, { withCredentials: true });
        const on = (e: MessageEvent) => { try { setJob((p) => ({ ...(p ?? x), ...JSON.parse(e.data) })); } catch { /* keep last */ } };
        for (const ev of ["progress", "succeeded", "failed"]) es.addEventListener(ev, on as EventListener);
        es.addEventListener("succeeded", () => es?.close());
        es.addEventListener("failed", () => es?.close());
        es.onerror = () => { es?.close(); get<MediaJob>(`/v1/media/jobs/${m.id}`).then(setJob, () => {}); };
      }
    }, (e: ApiError) => setErr(e.status === 404 ? "This result has expired or was already downloaded. Results are kept for 60 minutes and delivered once." : e.message));
    return () => es?.close();
  }, [m.id]);
  useEffect(() => {
    if (job?.status !== "succeeded" || fetched.current) return;
    fetched.current = true;
    fetch(`/v1/media/jobs/${m.id}/content`, { credentials: "same-origin", headers: headers() })
      .then(async (r) => { if (!r.ok) throw await toApiError(r); const b = await r.blob(); setMime(b.type); setUrl(URL.createObjectURL(b)); })
      .catch((e: Error) => setErr(e.message));
  }, [job?.status, m.id]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <div className="chat-media" data-kind={m.kind}>
      {url ? (
        mime.startsWith("image/") ? <img src={url} alt={m.prompt} />
          : mime.startsWith("video/") ? <video src={url} controls playsInline />
          : mime.startsWith("audio/") ? <audio src={url} controls />
          : <a href={url} download>Download the result</a>
      ) : err || job?.error ? (
        <p className="chat-media-msg" style={{ color: "var(--bad)" }}>{err ?? job?.error}</p>
      ) : (
        <div className="chat-media-wait">
          <span className="label">{job?.status ?? "starting"} · {m.kind}</span>
          <div className="chat-bar"><i style={{ width: `${Math.max(4, job?.progress ?? 0)}%` }} /></div>
          <span className="muted num" style={{ fontSize: "var(--step-micro)" }}>{job?.progress ?? 0}%</span>
        </div>
      )}
      {url && <a className="chat-act" href={url} download={`hollow-${m.id}`}><Icon name="deposit" size={13} />Save</a>}
    </div>
  );
}

function Purse({ signedIn, pow, trialErr, onRetry, onConnect }: { signedIn: boolean; pow: PowProgress | null; trialErr: string | null; onRetry: () => void; onConnect: () => void }) {
  if (signedIn) return <Balance />;
  return <TrialPurse pow={pow} err={trialErr} onRetry={onRetry} onConnect={onConnect} />;
}

function Balance() {
  const bal = useBalance();
  return (
    <div className="chat-purse">
      <p className="label" style={{ color: "var(--fg-muted)" }}>Balance</p>
      <p className="display display-3 num">{bal.data ? <Money v={bal.data.available} /> : "…"}</p>
      <Link className="pill pill-sm" href="/app/deposit">Deposit</Link>
    </div>
  );
}

function TrialPurse({ pow, err, onRetry, onConnect }: { pow: PowProgress | null; err: string | null; onRetry: () => void; onConnect: () => void }) {
  const trial = useTrialStatus();
  const t = trial.data;
  if (t && !t.enabled) return <div className="chat-purse"><p className="label" style={{ color: "var(--fg-muted)" }}>Free trial</p><p className="muted">Switched off on this deployment. Connect a wallet to chat.</p></div>;
  return (
    <div className="chat-purse">
      <div className="flex items-start justify-between gap-2">
        <p className="label" style={{ color: "var(--fg-muted)" }}>Free trial · today</p>
        <button className="pill pill-sm" onClick={onConnect}>Connect</button>
      </div>
      {err ? (
        <><p style={{ color: "var(--bad)", fontSize: "var(--step-small)" }}>{err}</p><button className="pill pill-sm" onClick={onRetry}>Try again</button></>
      ) : pow || !t?.started ? (
        <>
          <p className="text-strong">Preparing your trial</p>
          <div className="chat-bar" aria-hidden><i style={{ width: `${pow ? Math.min(96, (pow.tried / 2 ** pow.bits) * 100) : 4}%` }} /></div>
          <p className="muted num" style={{ fontSize: "var(--step-micro)" }}>{pow ? `${pow.tried.toLocaleString()} hashes${pow.rate ? ` · ${Math.round(pow.rate).toLocaleString()}/s` : ""}` : "Fetching a puzzle…"} · once per browser</p>
        </>
      ) : (
        <>
          <p className="display display-3 num">{t.chat_left}<small className="muted" style={{ fontSize: "var(--step-small)" }}> of {t.chat_per_day} chats left</small></p>
          <div className="chat-dots" aria-hidden>{Array.from({ length: 30 }, (_, i) => <i key={i} data-on={i < Math.round((t.chat_left / Math.max(1, t.chat_per_day)) * 30)} />)}</div>
          <p className="muted num chat-media-left" style={{ fontSize: "var(--step-micro)" }}><Icon name="image" size={12} /> {t.media_left} of {t.media_per_day} images, clips or tracks left · resets 00:00 UTC</p>
        </>
      )}
    </div>
  );
}
