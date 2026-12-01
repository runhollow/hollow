// Routes a model to its upstream refs in order. Fallback happens only BEFORE the first byte (a started stream
// is never switched). Each (adapter, model) has a circuit breaker and each adapter a concurrency limit.
import { M } from "@hollow/shared";
import type { ChatAdapter, MediaAdapter, SealedAdapter, UpstreamBody } from "./types";
import { parseRoute } from "./upstream";
import { thinkAllowance } from "./adapters/openai";

type CircuitState = { failures: number; openUntil: number; halfOpenInFlight: boolean };

export class CircuitBreaker {
  private s = new Map<string, CircuitState>();
  constructor(private threshold = 5, private cooldownMs = 30_000, private now = () => Date.now()) {}
  private get(k: string) {
    let x = this.s.get(k);
    if (!x) this.s.set(k, (x = { failures: 0, openUntil: 0, halfOpenInFlight: false }));
    return x;
  }
  /** May a request go to this route now? While open: no. After the cooldown: one trial request (half-open). */
  allow(k: string) {
    const x = this.get(k);
    if (x.failures < this.threshold) return true;
    if (this.now() < x.openUntil || x.halfOpenInFlight) return false;
    x.halfOpenInFlight = true;
    return true;
  }
  success(k: string) {
    this.s.set(k, { failures: 0, openUntil: 0, halfOpenInFlight: false });
    M.circuit.set({ route: k }, 0);
  }
  failure(k: string) {
    const x = this.get(k);
    x.failures++;
    x.halfOpenInFlight = false;
    if (x.failures >= this.threshold) {
      x.openUntil = this.now() + this.cooldownMs;
      M.circuit.set({ route: k }, 1);
    }
  }
  isOpen(k: string) { const x = this.get(k); return x.failures >= this.threshold && this.now() < x.openUntil; }
}

export class Semaphore {
  private active = 0;
  private waiters: (() => void)[] = [];
  constructor(private max: number) {}
  async acquire(signal?: AbortSignal) {
    if (this.active < this.max) { this.active++; return; }
    await new Promise<void>((res, rej) => {
      const w = () => { this.active++; res(); };
      this.waiters.push(w);
      signal?.addEventListener("abort", () => { this.waiters = this.waiters.filter((x) => x !== w); rej(new Error("aborted")); }, { once: true });
    });
  }
  release() {
    this.active--;
    this.waiters.shift()?.();
  }
}

/** Wrap a response so the semaphore slot frees when its body ends, errors or is cancelled. */
function releaseOnEnd(r: Response, release: () => void): Response {
  if (!r.body) { release(); return r; }
  let done = false;
  const once = () => { if (!done) { done = true; release(); } };
  const reader = r.body.getReader();
  const body = new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      try {
        const { done: d, value } = await reader.read();
        if (d) { once(); ctrl.close(); } else ctrl.enqueue(value);
      } catch (e) { once(); ctrl.error(e); }
    },
    cancel(reason) { once(); return reader.cancel(reason); },
  });
  return new Response(body, { status: r.status, headers: r.headers });
}

export type RouteResult = { response: Response; provider: string; route: string };

export class ProviderRouter {
  readonly breaker: CircuitBreaker;
  private sems = new Map<string, Semaphore>();
  constructor(
    readonly chatAdapters: Record<string, ChatAdapter>,
    readonly mediaAdapters: Record<string, MediaAdapter>,
    readonly sealedAdapters: Record<string, SealedAdapter>,
    opts: { threshold?: number; cooldownMs?: number; concurrency?: number } = {},
  ) {
    this.breaker = new CircuitBreaker(opts.threshold ?? 5, opts.cooldownMs ?? 30_000);
    for (const n of Object.keys(chatAdapters)) this.sems.set(n, new Semaphore(opts.concurrency ?? 64));
  }

  /** First route that is configured and not circuit-open. */
  available(routes: string[]) {
    return routes.map(parseRoute).find((r) => (this.chatAdapters[r.adapter]?.configured() || this.mediaAdapters[r.adapter]?.configured() || !!this.sealedAdapters[r.adapter]) && !this.breaker.isOpen(`${r.adapter}:${r.model}`));
  }

  async chat(routes: string[], body: UpstreamBody, signal: AbortSignal): Promise<RouteResult> {
    let last: { status: number; text: string } | null = null;
    for (const ref of routes) {
      const r = parseRoute(ref);
      const a = this.chatAdapters[r.adapter];
      const key = `${r.adapter}:${r.model}`;
      if (!a?.configured() || !this.breaker.allow(key)) continue;
      const sem = this.sems.get(r.adapter)!;
      await sem.acquire(signal);
      const t0 = performance.now();
      let res: Response;
      try {
        res = await a.chat(r.model, r.opts, body, signal);
      } catch (e) {
        sem.release();
        if (signal.aborted) throw e;
        this.breaker.failure(key);
        last = { status: 502, text: "did not answer" };
        continue;
      }
      M.ttfb.observe({ provider: r.adapter }, (performance.now() - t0) / 1000);
      if (res.ok && res.body) {
        this.breaker.success(key);
        return { response: releaseOnEnd(res, () => sem.release()), provider: r.adapter, route: ref };
      }
      sem.release();
      const text = await res.text().catch(() => "");
      if (res.status >= 500 || res.status === 429) {
        if (res.status >= 500) this.breaker.failure(key);
        last = { status: res.status, text };
        continue;
      }
      // 4xx: the request itself is wrong; another host would refuse it too
      return { response: new Response(text, { status: res.status }), provider: r.adapter, route: ref };
    }
    return { response: new Response(last?.text ?? "No host is available for this model right now", { status: last?.status ?? 503 }), provider: "none", route: "" };
  }

  /** Reasoning tokens the worst route of a model may add on top of max_tokens (route option think=N). */
  thinkFor(routes: string[]) {
    return Math.max(0, ...routes.map(parseRoute).filter((r) => this.chatAdapters[r.adapter]).map((r) => thinkAllowance(r.opts)));
  }
  chatAdapterFor(routes: string[]) {
    const r = routes.map(parseRoute).find((x) => this.chatAdapters[x.adapter]);
    return r ? { adapter: this.chatAdapters[r.adapter], route: r } : null;
  }
  mediaFor(routes: string[]) {
    const r = routes.map(parseRoute).find((x) => this.mediaAdapters[x.adapter]?.configured());
    return r ? { adapter: this.mediaAdapters[r.adapter], route: r } : null;
  }
  sealedFor(routes: string[]) {
    const r = routes.map(parseRoute).find((x) => this.sealedAdapters[x.adapter]);
    return r ? { adapter: this.sealedAdapters[r.adapter], route: r } : null;
  }
}
