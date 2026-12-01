// Claude through the official Anthropic SDK. Converts the allow-listed OpenAI-format body into a Messages API
// request and Claude's answer (text, tool use, usage, stop reason) back into OpenAI format, streamed or not.
// Current Claude models reject sampling params (temperature/top_p/top_k) and forced tool_choice, so those are
// dropped/mapped here. Route options: effort=low|medium|high|xhigh|max, fallbacks=default (server-side refusal fallback),
// think=N (extra output tokens for adaptive thinking, held by the gateway too).
import Anthropic from "@anthropic-ai/sdk";
import type { ChatAdapter, Msg, UpstreamBody } from "../types";
import { sse } from "../upstream";
import { thinkAllowance } from "./openai";

type Block = Record<string, unknown>;
const FINISH: Record<string, string> = { end_turn: "stop", stop_sequence: "stop", max_tokens: "length", tool_use: "tool_calls", refusal: "content_filter", pause_turn: "stop" };
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

function partsToBlocks(c: unknown): Block[] {
  if (typeof c === "string") return c.length ? [{ type: "text", text: c }] : [];
  if (!Array.isArray(c)) return [];
  const out: Block[] = [];
  for (const p of c as Block[]) {
    if (p.type === "text" && typeof p.text === "string" && p.text.length) out.push({ type: "text", text: p.text });
    else if (p.type === "image_url") {
      const url = typeof p.image_url === "string" ? p.image_url : (p.image_url as { url: string })?.url;
      const m = /^data:([^;]+);base64,(.*)$/.exec(url ?? "");
      if (m) out.push({ type: "image", source: { type: "base64", media_type: m[1], data: m[2] } });
      else if (url) out.push({ type: "image", source: { type: "url", url } });
    }
  }
  return out;
}

export function toAnthropicParams(model: string, opts: Record<string, string>, body: UpstreamBody) {
  const system = body.messages.filter((m) => m.role === "system" || m.role === "developer").map((m) => partsToBlocks(m.content).map((b) => b.text).join("\n")).filter(Boolean).join("\n\n");
  const messages: { role: "user" | "assistant"; content: Block[] | string }[] = [];
  for (const m of body.messages as Msg[]) {
    if (m.role === "user") messages.push({ role: "user", content: partsToBlocks(m.content) });
    else if (m.role === "assistant") {
      const blocks = partsToBlocks(m.content);
      for (const tc of (m.tool_calls as { id: string; function: { name: string; arguments: string } }[] | undefined) ?? []) {
        let input: unknown = {};
        try { input = JSON.parse(tc.function.arguments || "{}"); } catch { input = {}; }
        blocks.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
      }
      messages.push({ role: "assistant", content: blocks });
    } else if (m.role === "tool") {
      const text = typeof m.content === "string" ? m.content : partsToBlocks(m.content).map((b) => b.text).join("\n");
      messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: m.tool_call_id, content: text || " " }] });
    }
  }
  for (const m of messages) if (Array.isArray(m.content) && !m.content.length) m.content = " ";
  if (messages[0]?.role !== "user") messages.unshift({ role: "user", content: " " }); // the first turn must be the user's

  const tools = (body.tools as { function?: { name: string; description?: string; parameters?: unknown; strict?: boolean } }[] | undefined)
    ?.filter((t) => t.function)
    .map((t) => ({ name: t.function!.name, description: t.function!.description ?? "", input_schema: t.function!.parameters ?? { type: "object", properties: {} }, ...(t.function!.strict ? { strict: true } : {}) }));
  // forced tool choice is rejected by current models: "required"/named become auto (the model still sees the tools)
  const tool_choice = tools?.length ? (body.tool_choice === "none" ? { type: "none" } : { type: "auto" }) : undefined;
  const stop = body.stop == null ? undefined : Array.isArray(body.stop) ? body.stop : [body.stop];

  return {
    model,
    max_tokens: body.max_tokens + thinkAllowance(opts),
    ...(system ? { system } : {}),
    messages,
    ...(tools?.length ? { tools, tool_choice } : {}),
    ...(stop?.length ? { stop_sequences: stop } : {}),
    ...(opts.effort ? { output_config: { effort: opts.effort } } : {}),
  };
}

export class AnthropicChat implements ChatAdapter {
  readonly name = "anthropic";
  private client: Anthropic | null = null;
  constructor(private apiKey: string, private timeoutMs = 600_000) {}
  configured() { return !!this.apiKey; }
  private sdk() { return (this.client ??= new Anthropic({ apiKey: this.apiKey, timeout: this.timeoutMs, maxRetries: 1 })); }

  preview(model: string, opts: Record<string, string>, body: UpstreamBody) {
    const fallbacks = opts.fallbacks === "default";
    return {
      url: "https://api.anthropic.com/v1/messages", method: "POST" as const,
      headers: { "x-api-key": "<pooled key, the same for every user>", "anthropic-version": "(set by the official SDK)", "Content-Type": "application/json", ...(fallbacks ? { "anthropic-beta": FALLBACK_BETA } : {}) },
      body: { ...toAnthropicParams(model, opts, body), ...(fallbacks ? { fallbacks: "default" } : {}), ...(body.stream ? { stream: true } : {}) },
    };
  }

  private create(params: Record<string, unknown>, opts: Record<string, string>, stream: boolean, signal: AbortSignal) {
    const c = this.sdk();
    if (opts.fallbacks === "default")
      return c.beta.messages.create({ ...params, stream, betas: [FALLBACK_BETA], fallbacks: "default" } as never, { signal }) as Promise<unknown>;
    return c.messages.create({ ...params, stream } as never, { signal }) as Promise<unknown>;
  }

  async chat(model: string, opts: Record<string, string>, body: UpstreamBody, signal: AbortSignal): Promise<Response> {
    const params = toAnthropicParams(model, opts, body);
    const id = "chatcmpl-" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
    const created = Math.floor(Date.now() / 1000);
    try {
      if (!body.stream) {
        const r = (await this.create(params, opts, false, signal)) as Anthropic.Message;
        const text = r.content.filter((b) => b.type === "text").map((b) => (b as Anthropic.TextBlock).text).join("");
        const tool_calls = r.content.filter((b) => b.type === "tool_use").map((b) => {
          const t = b as Anthropic.ToolUseBlock;
          return { id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.input) } };
        });
        const inTok = r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0);
        return Response.json({
          id, object: "chat.completion", created, model,
          choices: [{ index: 0, message: { role: "assistant", content: text || null, ...(tool_calls.length ? { tool_calls } : {}) }, finish_reason: FINISH[r.stop_reason ?? ""] ?? "stop" }],
          usage: { prompt_tokens: inTok, completion_tokens: r.usage.output_tokens, total_tokens: inTok + r.usage.output_tokens },
        });
      }
      const events = (await this.create(params, opts, true, signal)) as AsyncIterable<Record<string, any>>;
      const enc = new TextEncoder();
      const base = { id, object: "chat.completion.chunk", created, model };
      return new Response(
        new ReadableStream<Uint8Array>({
          async start(ctrl) {
            let inTok = 0, outTok = 0, finish = "stop";
            const toolIndex = new Map<number, number>();
            const push = (o: unknown) => ctrl.enqueue(enc.encode(sse(o)));
            push({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] });
            try {
              for await (const e of events) {
                if (e.type === "message_start") {
                  const u = e.message.usage;
                  inTok = u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
                } else if (e.type === "content_block_start" && e.content_block?.type === "tool_use") {
                  const ti = toolIndex.size;
                  toolIndex.set(e.index, ti);
                  push({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: ti, id: e.content_block.id, type: "function", function: { name: e.content_block.name, arguments: "" } }] }, finish_reason: null }] });
                } else if (e.type === "content_block_delta") {
                  if (e.delta.type === "text_delta") push({ ...base, choices: [{ index: 0, delta: { content: e.delta.text }, finish_reason: null }] });
                  else if (e.delta.type === "input_json_delta" && toolIndex.has(e.index))
                    push({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: toolIndex.get(e.index), function: { arguments: e.delta.partial_json } }] }, finish_reason: null }] });
                  // thinking deltas are not forwarded; their tokens are billed inside output_tokens
                } else if (e.type === "message_delta") {
                  outTok = e.usage?.output_tokens ?? outTok;
                  finish = FINISH[e.delta?.stop_reason ?? ""] ?? "stop";
                }
              }
              push({ ...base, choices: [{ index: 0, delta: {}, finish_reason: finish }] });
              push({ ...base, choices: [], usage: { prompt_tokens: inTok, completion_tokens: outTok, total_tokens: inTok + outTok } });
              ctrl.enqueue(enc.encode("data: [DONE]\n\n"));
              ctrl.close();
            } catch (err) {
              ctrl.error(err); // the gateway settles on what already arrived
            }
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } },
      );
    } catch (e) {
      // most specific first; the router treats 429/5xx as retryable on the next route, 4xx as the caller's error
      if (e instanceof Anthropic.RateLimitError) return new Response("Claude is rate limited right now", { status: 429 });
      if (e instanceof Anthropic.BadRequestError) return new Response(e.message.slice(0, 300), { status: 400 });
      if (e instanceof Anthropic.APIError && e.status) return new Response(e.message.slice(0, 300), { status: e.status >= 400 ? e.status : 502 });
      throw e; // connection failure: the router tries the next route
    }
  }
}
