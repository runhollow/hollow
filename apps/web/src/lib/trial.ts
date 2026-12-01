"use client";
// Starts a free trial with no wallet: fetch a proof-of-work puzzle, solve it in a Web Worker, redeem the nonce
// for the httpOnly trial cookie. The puzzle is what makes farming trial cookies cost something.
import { useCallback, useEffect, useState } from "react";
import { useInvalidate, useMe, useTrialStatus } from "./queries";
import { get, post } from "./api/client";
import type { TrialChallenge } from "./api/types";

export type PowProgress = { tried: number; rate?: number; bits: number };

export function startTrial(onProgress?: (p: PowProgress) => void): { done: Promise<void>; cancel: () => void } {
  let worker: Worker | null = null;
  let cancelled = false;
  const done = (async () => {
    const c = await get<TrialChallenge>("/api/trial/challenge");
    if (cancelled) return;
    onProgress?.({ tried: 0, bits: c.bits });
    const nonce = await new Promise<string>((resolve, reject) => {
      worker = new Worker(new URL("./pow.worker.ts", import.meta.url), { type: "module" });
      worker.onerror = (e) => reject(new Error(e.message || "The puzzle worker failed"));
      worker.onmessage = (e: MessageEvent<{ type: string; tried: number; rate?: number; nonce?: string }>) => {
        if (e.data.type === "progress") onProgress?.({ tried: e.data.tried, rate: e.data.rate, bits: c.bits });
        else if (e.data.nonce) resolve(e.data.nonce);
      };
      worker.postMessage({ salt: c.salt, bits: c.bits });
    }).finally(() => worker?.terminate());
    if (cancelled) return;
    await post("/api/trial/start", { id: c.id, nonce });
  })();
  return { done, cancel: () => { cancelled = true; worker?.terminate(); } };
}

/**
 * The guest trial as a hook: starts the puzzle in the background once the caller is known to be a guest, and
 * exposes progress, the status counts and `ensure()` for a send that must wait for the cookie. The run is shared
 * by every component on the page (module state), so the shell and a page can both use the hook without solving
 * the puzzle twice.
 */
let shared: Promise<void> | null = null;
let sharedPow: PowProgress | null = null;
let failed = false; // no auto-restart after a failure; retry() is explicit
const listeners = new Set<(p: PowProgress | null) => void>();
const emit = (p: PowProgress | null) => { sharedPow = p; listeners.forEach((f) => f(p)); };

export function useGuestTrial() {
  const me = useMe();
  const status = useTrialStatus();
  const inv = useInvalidate();
  const guest = !me.isPending && !me.data;
  const [pow, setPow] = useState<PowProgress | null>(sharedPow);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { listeners.add(setPow); return () => { listeners.delete(setPow); }; }, []);
  const started = !!status.data?.started;
  // a trial that already started keeps its cookie: starting again would hand out a fresh identity (and quota)
  const ensure = useCallback(() => {
    if (started) return Promise.resolve();
    if (shared) return shared;
    setErr(null);
    shared = startTrial(emit).done
      .then(() => inv("trial"))
      .then(() => { emit(null); shared = null; })
      .catch((e: Error) => { setErr(e.message); emit(null); shared = null; failed = true; throw e; });
    return shared;
  }, [inv, started]);
  const t = status.data;
  useEffect(() => { if (guest && t?.enabled && !t.started && !failed) ensure().catch(() => {}); }, [guest, t?.enabled, t?.started, ensure]);
  return { guest, status: t, pow, err, ensure, retry: () => { failed = false; ensure().catch(() => {}); } };
}
