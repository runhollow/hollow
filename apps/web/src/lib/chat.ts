"use client";
// Streams a chat completion through the gateway, with stop (abort) and the receipt at the end.
import { useCallback, useRef, useState } from "react";
import { ApiError, headers, toApiError } from "./api/client";
import type { CallReceipt } from "./api/types";
import { SseParser } from "./sse";

export type Msg = { role: "system" | "user" | "assistant"; content: string };
export type Turn = Msg & { receipt?: CallReceipt; usage?: { prompt: number; completion: number }; error?: string; errorCode?: string; trial?: boolean; stopped?: boolean; callId?: string; ms?: number };

export function useChatStream() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const ctl = useRef<AbortController | null>(null);

  const send = useCallback(async (model: string, history: Msg[], opts: { max_tokens?: number; temperature?: number; system?: string; apiKey?: string; trial?: boolean; turns?: Turn[] } = {}) => {
    const msgs: Msg[] = [...(opts.system ? [{ role: "system" as const, content: opts.system }] : []), ...history];
    // `turns` lets a caller keep its full list on screen (receipts, media turns); the request still sends `history`
    setTurns([...(opts.turns ?? history), { role: "assistant", content: "", ...(opts.trial ? { trial: true } : {}) }]);
    setBusy(true);
    const ac = new AbortController();
    ctl.current = ac;
    const t0 = performance.now();
    const patch = (f: (t: Turn) => Turn) => setTurns((ts) => [...ts.slice(0, -1), f(ts.at(-1)!)]);
    try {
      const r = await fetch("/v1/chat/completions", {
        method: "POST", signal: ac.signal, credentials: "same-origin",
        headers: headers({ "content-type": "application/json", ...(opts.apiKey ? { authorization: `Bearer ${opts.apiKey}` } : {}) }),
        body: JSON.stringify({ model, messages: msgs, stream: true, max_tokens: opts.max_tokens ?? 512, ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}) }),
      });
      if (!r.ok || !r.body) throw await toApiError(r);
      const callId = r.headers.get("x-hollow-call-id") ?? undefined;
      patch((t) => ({ ...t, callId }));
      const p = new SseParser();
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const ev of p.push(value)) {
          if (ev.type === "text") patch((t) => ({ ...t, content: t.content + ev.text }));
          else if (ev.type === "usage") patch((t) => ({ ...t, usage: { prompt: ev.prompt, completion: ev.completion } }));
          else if (ev.type === "receipt") patch((t) => ({ ...t, receipt: ev.receipt }));
          else if (ev.type === "error") patch((t) => ({ ...t, error: ev.message }));
        }
      }
    } catch (e) {
      if ((e as Error).name === "AbortError") patch((t) => ({ ...t, stopped: true }));
      else patch((t) => ({ ...t, error: e instanceof Error ? e.message : String(e), errorCode: e instanceof ApiError ? e.code : undefined }));
    } finally {
      patch((t) => ({ ...t, ms: Math.round(performance.now() - t0) }));
      setBusy(false);
      ctl.current = null;
    }
  }, []);

  const stop = useCallback(() => ctl.current?.abort(), []);
  const reset = useCallback(() => setTurns([]), []);
  return { turns, busy, send, stop, reset, setTurns };
}
