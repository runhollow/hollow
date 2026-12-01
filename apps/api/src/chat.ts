// The chat pipeline shared by /v1/chat/completions (OpenAI format) and /v1/messages (Anthropic format):
// hold the worst case -> route to a host (fallback before the first byte) -> relay -> settle to real usage.
import type { FastifyReply, FastifyRequest } from "fastify";
import { holdCall, settleCall, type Settlement } from "@hollow/ledger";
import { keyAllows } from "@hollow/auth";
import { chatCost, chatHold, chatListCost, estimateInputTokens, withDiscount, type Model } from "@hollow/pricing";
import { buildUpstreamBody, maxOutOf, sseData, type RouteResult } from "@hollow/providers";
import { ApiError } from "@hollow/shared";
import { receiptLeaf } from "@hollow/chain";
import type { Ctx } from "./context";
import { releaseTrial, reserveTrial, resolveCaller, type Caller } from "./caller";

export type ChatBody = Record<string, unknown> & { model: string; messages: { role: string; content: unknown }[]; stream?: boolean; tools?: unknown[] };
export type Tokens = { tokIn: bigint; tokOut: bigint };

export type Started = {
  m: Model;
  caller: Caller;
  callId: string;
  estIn: bigint;
  upstream: RouteResult;
  signal: AbortSignal;
  /** Settle once (later calls return the first result). failed = nothing useful was delivered: charge 0. */
  settle: (t: Tokens | null, failed: boolean) => Promise<Settlement>;
};

export const countTokens = (text: string) => (text ? estimateInputTokens([{ role: "assistant", content: text }]) - 4n : 0n);

export async function startChat(ctx: Ctx, req: FastifyRequest, reply: FastifyReply, body: ChatBody): Promise<Started> {
  const m = await ctx.catalog.get(body.model);
  if (!m || m.kind !== "chat") throw new ApiError("model_not_found", `Model "${body.model}" does not exist. See GET /v1/models.`);
  if (m.tier === "sealed") throw new ApiError("invalid_request", `${m.id} is a Sealed model: use POST /v1/sealed/chat/completions with an encrypted request`);

  const maxOut = maxOutOf(body, ctx.cfg.MAX_OUTPUT_TOKENS);
  // the hold covers the reasoning allowance a route adds upstream, so a thinking model never overdraws
  const holdOut = maxOut + ctx.router.thinkFor(m.routes);
  const estIn = estimateInputTokens(body.messages, body.tools);
  if (m.context && Number(estIn) > m.context) throw new ApiError("invalid_request", `About ${estIn} input tokens; ${m.id} accepts ${m.context}`);
  const worst = chatHold(m, estIn, BigInt(holdOut), ctx.cfg.HOLD_MARGIN_BPS);

  const caller = await resolveCaller(ctx, req, reply, { minMicro: worst, trialOk: m.free });
  keyAllows(caller.key, m.id, "inference");
  if (caller.source === "trial" && !m.free) throw new ApiError("trial_exhausted", "The free trial covers free models only. Connect a wallet for this one.");
  if (!ctx.router.available(m.routes)) throw new ApiError("model_paused", `${m.id} has no healthy host right now. Try again shortly or pick another model.`);

  const discount = caller.accountId ? await ctx.discountFor(caller.accountId) : 0;
  const amount = chatHold(m, estIn, BigInt(holdOut), ctx.cfg.HOLD_MARGIN_BPS, discount);
  await reserveTrial(ctx, caller, false, amount);
  let hold;
  try {
    hold = await holdCall(ctx.db, { accountId: caller.accountId, keyId: caller.keyId, modelId: m.id, priceVersion: m.price.version, kind: "chat", source: caller.source, amount, discountBps: discount });
  } catch (e) {
    await releaseTrial(ctx, caller, amount);
    throw e;
  }

  // Cancel the upstream call when the client goes away or the request runs too long.
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new Error("timeout")), ctx.cfg.MAX_REQUEST_SECONDS * 1000);
  reply.raw.on("close", () => { if (!reply.raw.writableFinished) ac.abort(new Error("client closed")); });

  let settled: Promise<Settlement> | null = null;
  let provider = "none";
  const settle = (t: Tokens | null, failed: boolean) =>
    (settled ??= (async () => {
      clearTimeout(timer);
      const tok = t ?? { tokIn: 0n, tokOut: 0n };
      const cost = failed ? 0n : withDiscount(chatCost(m.price, tok.tokIn, tok.tokOut), discount);
      const list = chatListCost(m.price, tok.tokIn, tok.tokOut);
      const s = await settleCall(ctx.db, hold, { cost, listCost: list, tokIn: tok.tokIn, tokOut: tok.tokOut, provider, failed }, ctx.billing);
      await releaseTrial(ctx, caller, s.held - s.charged);
      return s;
    })());

  let upstream: RouteResult;
  try {
    upstream = await ctx.router.chat(m.routes, buildUpstreamBody(body, maxOut), ac.signal);
  } catch (e) {
    await settle(null, true);
    throw ac.signal.aborted ? new ApiError("upstream_error", "Request cancelled", undefined, 499) : e;
  }
  provider = upstream.provider;
  if (!upstream.response.ok) {
    await settle(null, true); // nothing was served: charge 0
    throw await upstreamError(upstream.response);
  }
  return { m, caller, callId: hold.callId, estIn, upstream, signal: ac.signal, settle };
}

async function upstreamError(r: Response) {
  const text = await r.text().catch(() => "");
  let msg = text.slice(0, 500);
  try { msg = (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? msg; } catch { /* plain text */ }
  if (r.status === 429) return new ApiError("rate_limited", "The model hosts are busy. Retry shortly.", { retry_after_seconds: 5 });
  if (r.status === 503 || r.status === 502) return new ApiError("model_paused", "No host could serve this model right now. Nothing was charged.");
  if (r.status >= 500) return new ApiError("upstream_error", "The model host failed before answering. Nothing was charged.");
  // Our pooled key was rejected: the caller can't fix that, and the host's text can quote part of the key.
  if (r.status === 401 || r.status === 403) return new ApiError("model_paused", "This model's host is not set up right now. Nothing was charged.");
  msg = msg.replace(/\b(sk|key|rk|pk)[-_][A-Za-z0-9*_-]{6,}/g, "[redacted]");
  return new ApiError("invalid_request", `The model host refused the request: ${msg || r.status}`, undefined, r.status === 413 ? 413 : 400);
}

export type StreamEvents = {
  /** Called with each upstream chunk (already parsed). Return what to write to the client. */
  onChunk(j: Record<string, unknown>): string | null;
  onError(msg: string): string;
  onEnd(s: Settlement, t: Tokens): string;
};

/**
 * Relay an upstream OpenAI SSE stream through `ev`, then settle. A break mid-stream charges only what was
 * delivered (tokens counted locally); a break before anything was delivered charges 0. Client disconnects
 * stop the upstream call and charge what was produced so far.
 */
export async function relayStream(reply: FastifyReply, s: Started, headers: Record<string, string>, ev: StreamEvents) {
  reply.hijack();
  const raw = reply.raw;
  const base = Object.fromEntries(Object.entries(reply.getHeaders()).map(([k, v]) => [k, String(v)]));
  raw.writeHead(200, { ...base, ...headers, "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
  raw.flushHeaders?.();
  const write = (x: string | null) => { if (x && !raw.destroyed) raw.write(x); };

  let usage: Tokens | null = null;
  let delivered = "";
  let broke = false;
  try {
    for await (const d of sseData(s.upstream.response.body!)) {
      if (d === "[DONE]") continue;
      let j: Record<string, unknown>;
      try { j = JSON.parse(d); } catch { continue; }
      const u = j.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
      if (u?.prompt_tokens != null) usage = { tokIn: BigInt(u.prompt_tokens), tokOut: BigInt(u.completion_tokens ?? 0) };
      for (const c of (j.choices as { delta?: { content?: string; tool_calls?: { function?: { name?: string; arguments?: string } }[] } }[] | undefined) ?? []) {
        delivered += c.delta?.content ?? "";
        for (const t of c.delta?.tool_calls ?? []) delivered += (t.function?.name ?? "") + (t.function?.arguments ?? "");
      }
      write(ev.onChunk(j));
      if (s.signal.aborted) break;
    }
  } catch {
    broke = true;
  }
  const t = usage ?? { tokIn: s.estIn, tokOut: countTokens(delivered) };
  const failed = !usage && !delivered; // nothing reached the client
  const st = await s.settle(t, failed).catch(() => null);
  if (broke && !s.signal.aborted) write(ev.onError(failed ? "The model host failed before answering. Nothing was charged." : "The model host stopped mid-answer. You were charged only for what was delivered."));
  if (st) write(ev.onEnd(st, t));
  raw.end();
}

export const receiptHeaders = (s: Settlement) => ({
  "x-hollow-call-id": s.callId,
  "x-hollow-cost-micro": s.charged.toString(),
  ...(s.receipt ? { "x-hollow-receipt-leaf": receiptLeaf(s.receipt) } : {}),
});
export const receiptJson = (s: Settlement) => ({ call_id: s.callId, cost_micro: s.charged.toString(), status: s.status, receipt: s.receipt, leaf: s.receipt ? receiptLeaf(s.receipt) : null });
