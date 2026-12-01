// Any OpenAI-compatible host (NVIDIA NIM, OpenRouter, Together, vLLM...). One pooled key, a fixed User-Agent,
// no client IP or headers forwarded.
// Route options (catalog route refs, e.g. "openai:nvidia/x?thinking=off"):
//   thinking=off  chat_template_kwargs.enable_thinking=false (NVIDIA Nemotron/MiniMax: answer without a reasoning pass)
//   effort=<v>    reasoning_effort=<v> (OpenAI, Gemini, StepFun)
//   think=<n>     n extra output tokens for a model whose reasoning can't be turned off; the gateway holds for them too
//   maxparam=completion  send max_completion_tokens instead of max_tokens (OpenAI reasoning models)
import type { ChatAdapter, UpstreamBody } from "../types";

/** Extra output tokens a route reserves for reasoning (0 when none). */
export const thinkAllowance = (opts: Record<string, string>) => Math.max(0, Math.min(32_000, Math.floor(Number(opts.think) || 0)));

export function withRouteOpts(body: UpstreamBody, opts: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...body, max_tokens: body.max_tokens + thinkAllowance(opts) };
  if (opts.thinking === "off") out.chat_template_kwargs = { enable_thinking: false };
  if (opts.effort) out.reasoning_effort = opts.effort;
  if (opts.maxparam === "completion") { out.max_completion_tokens = out.max_tokens; delete out.max_tokens; }
  return out;
}

export class OpenAICompatChat implements ChatAdapter {
  readonly name: string;
  /** timeoutMs bounds a non-streamed reply. firstByteMs bounds how long a stream may wait for its headers, so a
   *  host that accepts the request and then hangs fails fast and trips the breaker. A started stream is bounded
   *  only by the caller's signal (MAX_REQUEST_SECONDS). */
  constructor(private baseUrl: string, private apiKey: string, private timeoutMs = 120_000, private firstByteMs = 30_000, name = "openai") { this.name = name; }
  configured() { return !!(this.baseUrl && this.apiKey); }

  private request(model: string, body: UpstreamBody, opts: Record<string, string> = {}) {
    return {
      url: `${this.baseUrl.replace(/\/$/, "")}/chat/completions`,
      method: "POST" as const,
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json", Accept: body.stream ? "text/event-stream" : "application/json", "User-Agent": "hollow" },
      body: { model, ...withRouteOpts(body, opts), ...(body.stream ? { stream_options: { include_usage: true } } : {}) },
    };
  }
  preview(model: string, o: Record<string, string>, body: UpstreamBody) {
    const r = this.request(model, body, o);
    return { ...r, headers: { ...r.headers, Authorization: "Bearer <pooled key, the same for every user>" } };
  }
  async chat(model: string, o: Record<string, string>, body: UpstreamBody, signal: AbortSignal) {
    const r = this.request(model, body, o);
    const init = { method: "POST", headers: r.headers, body: JSON.stringify(r.body) };
    if (!body.stream) return fetch(r.url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]) });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(new Error(`host sent no headers in ${this.firstByteMs} ms`)), this.firstByteMs);
    try {
      return await fetch(r.url, { ...init, signal: AbortSignal.any([signal, ac.signal]) });
    } finally {
      clearTimeout(timer);
    }
  }
  async embeddings(model: string, input: string[], signal: AbortSignal) {
    const r = await fetch(`${this.baseUrl.replace(/\/$/, "")}/embeddings`, {
      method: "POST", headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json", "User-Agent": "hollow" },
      body: JSON.stringify({ model, input }), signal,
    });
    if (!r.ok) throw new Error(`embeddings host ${r.status}`);
    const j = (await r.json()) as { data: { embedding: number[] }[]; usage?: { prompt_tokens?: number } };
    return { vectors: j.data.map((d) => d.embedding), tokens: j.usage?.prompt_tokens ?? 0 };
  }
  async health() {
    if (!this.configured()) return false;
    try {
      return (await fetch(`${this.baseUrl.replace(/\/$/, "")}/models`, { headers: { Authorization: `Bearer ${this.apiKey}` }, signal: AbortSignal.timeout(5000) })).ok;
    } catch {
      return false;
    }
  }
}
