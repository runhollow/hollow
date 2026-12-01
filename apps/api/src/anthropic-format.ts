// Anthropic Messages format <-> the gateway's internal OpenAI format. Lets Anthropic SDK clients point their
// base URL at Hollow and call any chat model (Claude or not).
import type { ChatBody, Tokens } from "./chat";

type Block = { type: string; text?: string; source?: { type: string; media_type?: string; data?: string; url?: string }; id?: string; name?: string; input?: unknown; tool_use_id?: string; content?: unknown; is_error?: boolean };
const blocks = (c: unknown): Block[] => (typeof c === "string" ? [{ type: "text", text: c }] : Array.isArray(c) ? (c as Block[]) : []);
const textOf = (c: unknown) => blocks(c).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n");

export function anthropicToOpenAI(b: Record<string, unknown>): ChatBody {
  const messages: ChatBody["messages"] = [];
  if (b.system) messages.push({ role: "system", content: textOf(b.system) });
  for (const m of b.messages as { role: string; content: unknown }[]) {
    const bs = blocks(m.content);
    if (m.role === "assistant") {
      const toolUses = bs.filter((x) => x.type === "tool_use");
      messages.push({
        role: "assistant",
        content: textOf(bs) || null,
        ...(toolUses.length ? { tool_calls: toolUses.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.input ?? {}) } })) } : {}),
      } as ChatBody["messages"][number]);
      continue;
    }
    for (const t of bs.filter((x) => x.type === "tool_result"))
      messages.push({ role: "tool", tool_call_id: t.tool_use_id, content: typeof t.content === "string" ? t.content : textOf(t.content) } as ChatBody["messages"][number]);
    const parts = bs.filter((x) => x.type === "text" || x.type === "image").map((x) =>
      x.type === "text" ? { type: "text", text: x.text ?? "" }
        : { type: "image_url", image_url: { url: x.source?.type === "base64" ? `data:${x.source.media_type};base64,${x.source.data}` : (x.source?.url ?? "") } });
    if (parts.length) messages.push({ role: "user", content: parts.every((p) => p.type === "text") ? parts.map((p) => (p as { text: string }).text).join("\n") : parts });
  }
  const tc = b.tool_choice as { type?: string; name?: string } | undefined;
  return {
    model: b.model as string,
    messages,
    max_tokens: b.max_tokens as number,
    stream: b.stream === true,
    ...(b.temperature != null ? { temperature: b.temperature } : {}),
    ...(b.top_p != null ? { top_p: b.top_p } : {}),
    ...(b.stop_sequences ? { stop: b.stop_sequences } : {}),
    ...(b.tools ? { tools: (b.tools as { name: string; description?: string; input_schema: unknown }[]).map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}),
    ...(tc?.type === "any" ? { tool_choice: "required" } : tc?.type === "tool" ? { tool_choice: { type: "function", function: { name: tc.name } } } : tc?.type === "none" ? { tool_choice: "none" } : {}),
  };
}

const STOP: Record<string, string> = { stop: "end_turn", length: "max_tokens", tool_calls: "tool_use", content_filter: "refusal" };

export function openAIToAnthropic(j: Record<string, unknown>, id: string, model: string, t: Tokens) {
  const ch = (j.choices as { message?: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] }; finish_reason?: string }[])?.[0];
  const content: unknown[] = [];
  if (ch?.message?.content) content.push({ type: "text", text: ch.message.content });
  for (const tc of ch?.message?.tool_calls ?? []) {
    let input: unknown = {};
    try { input = JSON.parse(tc.function.arguments || "{}"); } catch { input = { _raw: tc.function.arguments }; }
    content.push({ type: "tool_use", id: tc.id, name: tc.function.name, input });
  }
  return {
    id, type: "message", role: "assistant", model, content,
    stop_reason: STOP[ch?.finish_reason ?? "stop"] ?? "end_turn", stop_sequence: null,
    usage: { input_tokens: Number(t.tokIn), output_tokens: Number(t.tokOut) },
  };
}

const ev = (type: string, data: Record<string, unknown>) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

/** Turns OpenAI stream chunks into Anthropic stream events. */
export class AnthropicStream {
  private started = false;
  private index = -1;
  private open: "text" | "tool" | null = null;
  private toolIdx = new Map<number, number>();
  private stop = "end_turn";
  constructor(private id: string, private model: string, private estIn: bigint) {}

  private start() {
    if (this.started) return "";
    this.started = true;
    return ev("message_start", { message: { id: this.id, type: "message", role: "assistant", model: this.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: Number(this.estIn), output_tokens: 0 } } });
  }
  private close() {
    if (!this.open) return "";
    this.open = null;
    return ev("content_block_stop", { index: this.index });
  }

  chunk(j: Record<string, unknown>): string {
    let out = this.start();
    const c = (j.choices as { delta?: { content?: string; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string | null }[] | undefined)?.[0];
    if (!c) return out;
    if (c.delta?.content) {
      if (this.open !== "text") { out += this.close(); this.index++; this.open = "text"; out += ev("content_block_start", { index: this.index, content_block: { type: "text", text: "" } }); }
      out += ev("content_block_delta", { index: this.index, delta: { type: "text_delta", text: c.delta.content } });
    }
    for (const t of c.delta?.tool_calls ?? []) {
      if (!this.toolIdx.has(t.index)) {
        out += this.close();
        this.index++;
        this.open = "tool";
        this.toolIdx.set(t.index, this.index);
        out += ev("content_block_start", { index: this.index, content_block: { type: "tool_use", id: t.id ?? `toolu_${this.index}`, name: t.function?.name ?? "", input: {} } });
      }
      if (t.function?.arguments) out += ev("content_block_delta", { index: this.toolIdx.get(t.index), delta: { type: "input_json_delta", partial_json: t.function.arguments } });
    }
    if (c.finish_reason) this.stop = STOP[c.finish_reason] ?? "end_turn";
    return out;
  }
  error(message: string) {
    return this.start() + ev("error", { error: { type: "api_error", message } });
  }
  end(t: Tokens) {
    return this.start() + this.close() + ev("message_delta", { delta: { stop_reason: this.stop, stop_sequence: null }, usage: { output_tokens: Number(t.tokOut) } }) + ev("message_stop", {});
  }
}
