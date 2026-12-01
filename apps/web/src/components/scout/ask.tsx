"use client";
// The hero's command bar: ask a model from the landing page through the same gateway, free trial and history as
// /chat. The trial puzzle starts only when the visitor reaches for the bar, so a passing visitor's CPU is left alone.
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as KeyEvt } from "react";
import type { Model } from "@/lib/api/types";
import { useRouter } from "next/navigation";
import { useChatStream } from "@/lib/chat";
import { newChatId, saveChat, titleOf } from "@/lib/chat-store";
import { useInvalidate, useMe, useModels, useTrialStatus } from "@/lib/queries";
import { startTrial, type PowProgress } from "@/lib/trial";

const MODEL_KEY = "hollow.chat.model";
const HINTS = ["explain a Merkle root in two lines", "what does the host see of me?", "write a haiku about privacy", "compare SHA-256 and Keccak"];

type Chip = { tag: string; tone: "blue" | "red" | "amber" | "violet"; text: string; href?: string; prompt?: string };
const CHIPS: Chip[] = [
  { tag: "Chat", tone: "blue", text: "ask a free model", prompt: "In two sentences: what is a Merkle root?" },
  { tag: "Video", tone: "red", text: "make a short clip", href: "/app/media" },
  { tag: "Image", tone: "amber", text: "make a picture", href: "/app/media" },
  { tag: "Proof", tone: "violet", text: "check a receipt", href: "/proof" },
];

export function Ask() {
  const router = useRouter();
  const me = useMe();
  const signedIn = !!me.data;
  const trial = useTrialStatus();
  const models = useModels();
  const inv = useInvalidate();
  const chat = useChatStream();
  const t = trial.data;
  const input = useRef<HTMLTextAreaElement>(null);

  const list = useMemo(() => (models.data?.data ?? []).filter((m) => m.hollow.kind === "chat" && m.hollow.tier === "anonymized" && !m.id.startsWith("hollow-")), [models.data]);
  const [modelId, setModelId] = useState("");
  useEffect(() => { setModelId(localStorage.getItem(MODEL_KEY) ?? ""); }, []);
  const model = list.find((m) => m.id === modelId);
  useEffect(() => {
    if (!list.length || me.isPending) return;
    const ok = (m: (typeof list)[number]) => m.hollow.available && (signedIn || m.hollow.free_trial);
    if (!model || !ok(model)) {
      // cheapest usable model first, so a stray "Go" never lands on the priciest one
      const pick = [...list].filter(ok).sort((a, b) => (a.hollow.price.output_per_1m ?? 0) - (b.hollow.price.output_per_1m ?? 0))[0] ?? list[0]!;
      if (pick.id !== modelId) setModelId(pick.id);
    }
  }, [list, model, modelId, signedIn, me.isPending]);
  const choose = (id: string) => { setModelId(id); localStorage.setItem(MODEL_KEY, id); };

  // "/" focuses the bar, like a command palette
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(el.tagName) && !el.isContentEditable) { e.preventDefault(); input.current?.focus(); }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);

  // the placeholder types a hint out, holds it, deletes it and moves on; it holds still while the bar has focus
  const [hint, setHint] = useState(HINTS[0]!);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (focused || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let w = 0, i = HINTS[0]!.length, dir = -1, id = 0 as unknown as ReturnType<typeof setTimeout>;
    const tick = () => {
      const word = HINTS[w % HINTS.length]!;
      i += dir;
      setHint(word.slice(0, Math.max(0, i)));
      if (dir > 0 && i >= word.length) { dir = -1; id = setTimeout(tick, 2200); return; }
      if (dir < 0 && i <= 0) { dir = 1; w++; id = setTimeout(tick, 260); return; }
      id = setTimeout(tick, dir > 0 ? 48 + Math.random() * 40 : 22);
    };
    id = setTimeout(tick, 2600);
    return () => clearTimeout(id);
  }, [focused]);

  const [pow, setPow] = useState<PowProgress | null>(null);
  const [trialErr, setTrialErr] = useState<string | null>(null);
  const run = useRef<Promise<void> | null>(null);
  const ensure = () => {
    if (signedIn || t?.started) return Promise.resolve();
    if (!run.current) {
      setTrialErr(null);
      run.current = startTrial(setPow).done.then(() => inv("trial")).then(() => setPow(null))
        .catch((e: Error) => { setTrialErr(e.message); setPow(null); run.current = null; throw e; });
    }
    return run.current;
  };

  const [text, setText] = useState("");
  const [asked, setAsked] = useState("");
  const locked = !!model && !signedIn && !model.hollow.free_trial;
  const outOfFree = !signedIn && !!t?.started && t.chat_left <= 0;
  const reply = chat.turns.at(-1);
  const needWallet = locked || outOfFree || /trial_exhausted|unauthenticated|payment_required/.test(reply?.errorCode ?? "");

  const send = async (q = text.trim()) => {
    if (!q || chat.busy || !model || locked || outOfFree) return;
    try { await ensure(); } catch { return; }
    setAsked(q);
    setText("");
    await chat.send(model.id, [{ role: "user", content: q }], { max_tokens: 700, trial: !signedIn });
    inv(signedIn ? "balance" : "trial");
  };

  const cont = async () => {
    const id = newChatId();
    await saveChat({ id, title: titleOf(asked), model: modelId, turns: chat.turns, updatedAt: Date.now() }).catch(() => {});
    router.push(`/chat?c=${id}`);
  };

  const free = list.filter((m) => m.hollow.free_trial);
  const note = !model ? "" : signedIn ? "billed per token" : model.hollow.free_trial ? (t?.started ? `free · ${Math.max(0, t.chat_left)} left today` : pow ? "free · preparing…" : "free") : "needs a wallet";

  return (
    <div className="sc-ask">
      <form className="sc-comp" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <label htmlFor="sc-q" className="sr-only">Ask Hollow</label>
        <textarea
          id="sc-q" ref={input} value={text} maxLength={4000} rows={2} autoComplete="off"
          placeholder={locked ? "This model needs a wallet. Pick a free one." : focused ? HINTS[0] : hint}
          onFocus={() => { setFocused(true); ensure().catch(() => {}); }}
          onBlur={() => setFocused(false)}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
        />
        <div className="sc-comp-bar">
          <ModelPicker list={list} value={modelId} onChange={choose} signedIn={signedIn} disabled={chat.busy || !list.length} />
          <span className="sc-comp-note">{note}</span>
          <kbd className="sc-bar-kbd" aria-hidden>/</kbd>
          {chat.busy
            ? <button type="button" className="sc-bar-go" onClick={chat.stop}>Stop</button>
            : needWallet
              ? <a className="sc-bar-go" href="/chat">Wallet</a>
              : <button className="sc-bar-go" disabled={!text.trim() || !model}>{pow ? "…" : <>Ask <Up /></>}</button>}
        </div>
      </form>

      <div className="sc-chips">
        {CHIPS.map((c) => c.href
          ? <a key={c.tag} className="sc-chip" href={c.href}><b data-tone={c.tone}>{c.tag}</b>{c.text}</a>
          : <button key={c.tag} type="button" className="sc-chip" onClick={() => send(c.prompt)}><b data-tone={c.tone}>{c.tag}</b>{c.text}</button>)}
      </div>

      {trialErr && <p className="sc-ask-err" role="alert">Couldn&apos;t start the free trial: {trialErr} <button type="button" onClick={() => ensure().catch(() => {})}>Try again</button></p>}

      {reply && reply.role === "assistant" && (
        <div className="sc-reply" aria-live="polite">
          <div className="sc-reply-head"><span>{model?.hollow.name ?? modelId}</span><span>{note}</span></div>
          <p className="sc-reply-q">{asked}</p>
          <div className="sc-reply-a" data-lenis-prevent>
            {reply.content}
            {chat.busy && <span className="sc-caret" aria-hidden />}
            {!reply.content && !chat.busy && !reply.error && <span className="sc-dim">(no text)</span>}
          </div>
          {reply.error && !needWallet && <p className="sc-ask-err" role="alert">{reply.error}</p>}
          {needWallet && reply.errorCode && <p className="sc-ask-err">{reply.errorCode === "trial_exhausted" ? "That's today's free prompts. They come back at midnight UTC, or connect a wallet to keep going." : "This model needs a wallet."}</p>}
          {!chat.busy && reply.content && (
            <div className="sc-reply-foot">
              <span>{reply.usage ? `${reply.usage.prompt} in · ${reply.usage.completion} out` : ""}{reply.ms ? ` · ${(reply.ms / 1000).toFixed(1)}s` : ""}{reply.receipt ? " · receipt kept" : ""}</span>
              <button type="button" onClick={cont}>Continue in Hollow Chat →</button>
            </div>
          )}
        </div>
      )}

      <p className="sc-ask-meta">{list.length ? `${list.filter((m) => m.hollow.available).length} chat models online · ${free.length} free without a wallet · ${new Set(list.map((m) => m.owned_by)).size} makers` : "Loading the model list…"}</p>
    </div>
  );
}

const Up = () => <svg viewBox="0 0 12 12" className="sc-arr" aria-hidden><path d="M3 9 9 3M4.5 3H9v4.5" /></svg>;
const per1m = (m: Model) => m.hollow.price.output_per_1m ?? 0;
const money = (v: number) => `$${v < 1 ? v.toFixed(2) : v % 1 ? v.toFixed(1) : v}`;
const ctxK = (n: number | null) => (n == null ? "" : n >= 1e6 ? `${n / 1e6}M ctx` : `${Math.round(n / 1000)}K ctx`);

/** The model menu: a button that opens a searchable list grouped by maker, usable and cheapest first in each group.
 *  The search box keeps focus and points at the highlighted row (aria-activedescendant), so arrows and Enter work. */
function ModelPicker({ list, value, onChange, signedIn, disabled }: { list: Model[]; value: string; onChange: (id: string) => void; signedIn: boolean; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hi, setHi] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const uid = useId();
  const cur = list.find((m) => m.id === value);
  const shown = useMemo(() => {
    const ok = (m: Model) => m.hollow.available && (signedIn || m.hollow.free_trial);
    const t = q.trim().toLowerCase();
    return list.filter((m) => !t || `${m.hollow.name} ${m.owned_by}`.toLowerCase().includes(t))
      .sort((a, b) => a.owned_by.localeCompare(b.owned_by) || Number(ok(b)) - Number(ok(a)) || per1m(a) - per1m(b));
  }, [list, q, signedIn]);
  const usable = (m: Model) => m.hollow.available && (signedIn || m.hollow.free_trial);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => { document.getElementById(`${uid}-${hi}`)?.scrollIntoView({ block: "nearest" }); }, [hi, uid, open]);

  const toggle = () => {
    if (!open) { setQ(""); setHi(Math.max(0, shown.findIndex((m) => m.id === value))); }
    setOpen(!open);
  };
  const pick = (m?: Model) => { if (!m || !usable(m)) return; onChange(m.id); setOpen(false); btn.current?.focus(); };
  const key = (e: KeyEvt) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(shown.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(shown[hi]); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
  };

  return (
    <div className="sc-pick" ref={root}>
      <button ref={btn} type="button" className="sc-pick-btn" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} onClick={toggle}>
        <i data-on={cur?.hollow.available ? "" : undefined} aria-hidden />
        <span className="sc-pick-name">{cur ? cur.hollow.name : list.length ? "Choose a model" : "Loading models…"}</span>
        {cur && <span className="sc-pick-maker">{cur.owned_by}</span>}
        <svg viewBox="0 0 12 12" className="sc-pick-chev" aria-hidden><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
      {open && (
        <div className="sc-pick-pop">
          <label className="sr-only" htmlFor={`${uid}-q`}>Search models</label>
          <input id={`${uid}-q`} className="sc-pick-q" autoFocus value={q} placeholder={`Search ${list.length} models`} autoComplete="off"
            role="combobox" aria-expanded aria-controls={`${uid}-list`} aria-activedescendant={shown[hi] ? `${uid}-${hi}` : undefined}
            onChange={(e) => { setQ(e.target.value); setHi(0); }} onKeyDown={key} />
          <ul id={`${uid}-list`} data-lenis-prevent role="listbox" aria-label="Models" className="sc-pick-list">
            {shown.map((m, i) => (
              <li key={m.id} role="presentation">
                {(i === 0 || shown[i - 1]!.owned_by !== m.owned_by) && <p className="sc-pick-group" aria-hidden>{m.owned_by}</p>}
                <div id={`${uid}-${i}`} role="option" aria-selected={m.id === value} aria-disabled={!usable(m)}
                  className="sc-pick-opt" data-hi={i === hi ? "" : undefined} onPointerEnter={() => setHi(i)} onClick={() => pick(m)}>
                  <i data-on={m.hollow.available ? "" : undefined} aria-hidden />
                  <span className="sc-pick-o-name">{m.hollow.name}</span>
                  <span className="sc-pick-o-meta">{[ctxK(m.hollow.context), m.hollow.vision && "vision", m.hollow.tools && "tools"].filter(Boolean).join(" · ")}</span>
                  <span className="sc-pick-o-price">{!m.hollow.available ? "offline" : !usable(m) ? "wallet" : !signedIn ? <b>Free</b> : `${money(per1m(m))}/1M`}</span>
                </div>
              </li>
            ))}
            {!shown.length && <li className="sc-pick-none">No model matches &ldquo;{q}&rdquo;</li>}
          </ul>
          <p className="sc-pick-foot"><span>{signedIn ? "Price per million output tokens" : "Free on the daily trial, no wallet"}</span><a href="/models">All models →</a></p>
        </div>
      )}
    </div>
  );
}
