// Incremental parser for Hollow's chat stream: OpenAI chunks as `data:` lines, the receipt as a `: receipt {...}`
// comment, a terminal `data: [DONE]`, and an error chunk if the host breaks mid-answer.
import type { CallReceipt } from "./api/types";

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "usage"; prompt: number; completion: number }
  | { type: "receipt"; receipt: CallReceipt }
  | { type: "error"; message: string }
  | { type: "done" };

export class SseParser {
  private buf = "";
  push(chunk: string): StreamEvent[] {
    this.buf += chunk;
    const out: StreamEvent[] = [];
    let i: number;
    while ((i = this.buf.indexOf("\n\n")) >= 0) {
      const block = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 2);
      for (const line of block.split("\n")) out.push(...parseLine(line));
    }
    return out;
  }
}

function parseLine(line: string): StreamEvent[] {
  if (line.startsWith(": receipt ")) {
    try { return [{ type: "receipt", receipt: JSON.parse(line.slice(10)) as CallReceipt }]; } catch { return []; }
  }
  if (!line.startsWith("data: ")) return [];
  const d = line.slice(6);
  if (d === "[DONE]") return [{ type: "done" }];
  let j: { choices?: { delta?: { content?: string | null } }[]; usage?: { prompt_tokens: number; completion_tokens: number }; error?: { message?: string } | string };
  try { j = JSON.parse(d); } catch { return []; }
  const ev: StreamEvent[] = [];
  if (j.error) ev.push({ type: "error", message: typeof j.error === "string" ? j.error : j.error.message ?? "The stream failed" });
  const t = j.choices?.[0]?.delta?.content;
  if (t) ev.push({ type: "text", text: t });
  if (j.usage) ev.push({ type: "usage", prompt: j.usage.prompt_tokens, completion: j.usage.completion_tokens });
  return ev;
}
