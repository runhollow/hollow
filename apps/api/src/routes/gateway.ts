import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { holdCall, settleCall } from "@hollow/ledger";
import { keyAllows } from "@hollow/auth";
import { chatCost, chatHold, chatListCost, estimateInputTokens, withDiscount } from "@hollow/pricing";
import { buildUpstreamBody, cleanChunk, maxOutOf, sse } from "@hollow/providers";
import { microToUsd } from "@hollow/shared";
import type { Ctx } from "../context";
import { listed } from "../listed";
import { route } from "../http";
import { rateLimit } from "../abuse";
import { releaseTrial, reserveTrial, resolveCaller } from "../caller";
import { countTokens, receiptHeaders, receiptJson, relayStream, startChat, type ChatBody } from "../chat";
import { anthropicToOpenAI, openAIToAnthropic, AnthropicStream } from "../anthropic-format";
import { ApiError, ipIdentityKey } from "../util";

const Message = z.object({ role: z.enum(["system", "developer", "user", "assistant", "tool"]), content: z.any() }).passthrough();
export const ChatSchema = z.object({
  model: z.string().min(1),
  messages: z.array(Message).min(1).max(2000),
  stream: z.boolean().optional(),
  max_tokens: z.number().int().positive().optional(),
  max_completion_tokens: z.number().int().positive().optional(),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  tools: z.array(z.any()).max(128).optional(),
  tool_choice: z.any().optional(),
  stop: z.union([z.string(), z.array(z.string()).max(4)]).optional(),
}).passthrough();

const AnthropicSchema = z.object({
  model: z.string().min(1),
  max_tokens: z.number().int().positive(),
  messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.any() })).min(1),
  system: z.any().optional(),
  stream: z.boolean().optional(),
  temperature: z.number().min(0).max(1).optional(),
  top_p: z.number().optional(),
  stop_sequences: z.array(z.string()).optional(),
  tools: z.array(z.object({ name: z.string(), description: z.string().optional(), input_schema: z.any() })).optional(),
  tool_choice: z.any().optional(),
}).passthrough();

const EmbedSchema = z.object({ model: z.string(), input: z.union([z.string(), z.array(z.string()).min(1).max(2048)]) });

export function gatewayRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, { method: "GET", url: "/v1/models", summary: "Models with prices, list prices and live availability", tags: ["inference"], auth: "none" }, async () => {
    const models = await ctx.catalog.all();
    return {
      object: "list",
      data: models.filter((m) => listed(ctx, m)).map((m) => {
        const p = m.price;
        const chat = m.kind === "chat" || m.kind === "embedding";
        const list = chat ? (p.listInPer1m != null ? { input_per_1m: microToUsd(p.listInPer1m), output_per_1m: microToUsd(p.listOutPer1m ?? 0n) } : null) : p.listUnit != null ? { per_unit: microToUsd(p.listUnit) } : null;
        return {
          id: m.id, object: "model", created: 0, owned_by: m.maker,
          hollow: {
            name: m.name, kind: m.kind, tier: m.tier, context: m.context, vision: m.vision, tools: m.tools, free_trial: m.free, unit: m.unit,
            price_version: p.version,
            price: chat ? { input_per_1m: microToUsd(p.inPer1m), output_per_1m: microToUsd(p.outPer1m) } : { per_unit: microToUsd(p.unit) },
            list_price: list, list_source: p.listSource,
            available: !!ctx.router.available(m.routes),
          },
        };
      }),
    };
  });

  // ---------- OpenAI chat completions ----------
  route(app, ctx, { method: "POST", url: "/v1/chat/completions", summary: "OpenAI-compatible chat completions (streaming or not). Identity fields are stripped before any host sees the request.", tags: ["inference"], auth: "none", body: ChatSchema }, async ({ req, reply, body }) => {
    const s = await startChat(ctx, req, reply, body as ChatBody);
    const id = `chatcmpl-${s.callId.replace(/-/g, "")}`;
    if (body.stream) {
      await relayStream(reply, s, { "x-hollow-call-id": s.callId }, {
        onChunk: (j) => sse(cleanChunk(j, s.m.id, id)),
        onError: (message) => sse({ error: { message, type: "upstream_error", code: "upstream_error" } }),
        // SSE comment lines are ignored by OpenAI clients; Hollow's SDK reads the receipt from it.
        onEnd: (st) => `: receipt ${JSON.stringify(receiptJson(st))}\n\ndata: [DONE]\n\n`,
      });
      return reply;
    }
    let j: Record<string, unknown>;
    try {
      j = (await s.upstream.response.json()) as Record<string, unknown>;
    } catch {
      await s.settle(null, true);
      throw new ApiError("upstream_error", "The model host sent an unreadable answer. Nothing was charged.");
    }
    const u = j.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
    const msg = (j.choices as { message?: { content?: string | null; tool_calls?: unknown } }[] | undefined)?.[0]?.message;
    const t = u?.prompt_tokens != null
      ? { tokIn: BigInt(u.prompt_tokens), tokOut: BigInt(u.completion_tokens ?? 0) }
      : { tokIn: s.estIn, tokOut: countTokens((msg?.content ?? "") + (msg?.tool_calls ? JSON.stringify(msg.tool_calls) : "")) };
    const st = await s.settle(t, false);
    reply.headers(receiptHeaders(st));
    return { ...cleanChunk(j, s.m.id, id), hollow: receiptJson(st) };
  });

  // ---------- Anthropic messages ----------
  route(app, ctx, { method: "POST", url: "/v1/messages", summary: "Anthropic Messages-compatible endpoint (text, images, tools; streaming or not)", tags: ["inference"], auth: "none", body: AnthropicSchema }, async ({ req, reply, body }) => {
    const oa = anthropicToOpenAI(body);
    const s = await startChat(ctx, req, reply, oa);
    const id = `msg_${s.callId.replace(/-/g, "")}`;
    if (body.stream) {
      const as = new AnthropicStream(id, body.model, s.estIn);
      await relayStream(reply, s, { "x-hollow-call-id": s.callId }, {
        onChunk: (j) => as.chunk(j),
        onError: (message) => as.error(message),
        onEnd: (st, t) => as.end(t) + `: receipt ${JSON.stringify(receiptJson(st))}\n\n`,
      });
      return reply;
    }
    let j: Record<string, unknown>;
    try { j = (await s.upstream.response.json()) as Record<string, unknown>; } catch {
      await s.settle(null, true);
      throw new ApiError("upstream_error", "The model host sent an unreadable answer. Nothing was charged.");
    }
    const u = j.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
    const t = u?.prompt_tokens != null ? { tokIn: BigInt(u.prompt_tokens), tokOut: BigInt(u.completion_tokens ?? 0) } : { tokIn: s.estIn, tokOut: 0n };
    const st = await s.settle(t, false);
    reply.headers(receiptHeaders(st));
    return openAIToAnthropic(j, id, body.model, t);
  });

  // ---------- embeddings ----------
  route(app, ctx, { method: "POST", url: "/v1/embeddings", summary: "OpenAI-compatible embeddings", tags: ["inference"], auth: "none", body: EmbedSchema }, async ({ req, reply, body }) => {
    const m = await ctx.catalog.get(body.model);
    if (!m || m.kind !== "embedding") throw new ApiError("model_not_found", `Embedding model "${body.model}" does not exist`);
    const input = typeof body.input === "string" ? [body.input] : body.input;
    const est = estimateInputTokens(input.map((x) => ({ role: "user", content: x })));
    const worst = chatHold(m, est, 0n, ctx.cfg.HOLD_MARGIN_BPS);
    const caller = await resolveCaller(ctx, req, reply, { minMicro: worst, trialOk: m.free });
    keyAllows(caller.key, m.id, "inference");
    const a = ctx.router.chatAdapterFor(m.routes);
    if (!a?.adapter.embeddings || !a.adapter.configured()) throw new ApiError("model_paused", `${m.id} has no host right now`);
    const discount = caller.accountId ? await ctx.discountFor(caller.accountId) : 0;
    const amount = chatHold(m, est, 0n, ctx.cfg.HOLD_MARGIN_BPS, discount);
    await reserveTrial(ctx, caller, false, amount);
    let hold;
    try {
      hold = await holdCall(ctx.db, { accountId: caller.accountId, keyId: caller.keyId, modelId: m.id, priceVersion: m.price.version, kind: "embedding", source: caller.source, amount, discountBps: discount });
    } catch (e) {
      await releaseTrial(ctx, caller, amount);
      throw e;
    }
    let out;
    try {
      out = await a.adapter.embeddings(a.route.model, input, AbortSignal.timeout(ctx.cfg.UPSTREAM_TIMEOUT_MS));
    } catch {
      await settleCall(ctx.db, hold, { cost: 0n, failed: true }, ctx.billing);
      await releaseTrial(ctx, caller, amount);
      throw new ApiError("upstream_error", "The embedding host failed. Nothing was charged.");
    }
    const tok = BigInt(out.tokens);
    const st = await settleCall(ctx.db, hold, { cost: withDiscount(chatCost(m.price, tok, 0n), discount), listCost: chatListCost(m.price, tok, 0n), tokIn: tok, provider: a.adapter.name }, ctx.billing);
    await releaseTrial(ctx, caller, st.held - st.charged);
    reply.headers(receiptHeaders(st));
    return { object: "list", model: m.id, data: out.vectors.map((embedding, index) => ({ object: "embedding", index, embedding })), usage: { prompt_tokens: out.tokens, total_tokens: out.tokens }, hollow: receiptJson(st) };
  });

  // ---------- transparency ----------
  route(app, ctx, { method: "POST", url: "/v1/outgoing", summary: "Show exactly what would be sent to the model host for this request (nothing is sent, nothing is charged)", tags: ["transparency"], auth: "none", body: ChatSchema }, async ({ req, body }) => {
    await rateLimit(ctx.db, `outgoing:${ipIdentityKey(ctx, req.ip)}`, ctx.cfg.RATE_LIMIT_ANON_RPM);
    const m = await ctx.catalog.get(body.model);
    if (!m || m.kind !== "chat") throw new ApiError("model_not_found", `Model "${body.model}" does not exist`);
    const a = ctx.router.chatAdapterFor(m.routes);
    if (!a) throw new ApiError("model_paused", `${m.id} has no chat host`);
    const up = buildUpstreamBody(body as ChatBody, maxOutOf(body, ctx.cfg.MAX_OUTPUT_TOKENS));
    const dropped = Object.keys(body).filter((k) => !(k in up) && !["model", "max_completion_tokens"].includes(k));
    return {
      model: m.id, host_adapter: a.adapter.name, request: a.adapter.preview(a.route.model, a.route.opts, up), dropped_fields: dropped,
      not_sent: ["your IP address", "your API key or session", "your wallet address", "the `user` field", "request headers"],
    };
  });
}
