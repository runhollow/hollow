// Deterministic mock host for development and tests. Test hooks in the last user message:
//   [[fail-before]]  host errors before any byte      [[fail-mid]]  stream breaks after a few chunks
//   [[slow]]         each chunk waits 30 ms            [[tool]]      answers with a tool call
// The "flaky" model always answers 503 (to exercise fallback and the circuit breaker).
import { createHash } from "node:crypto";
import type { ChatAdapter, UpstreamBody } from "../types";
import { sse } from "../upstream";

const textOf = (c: unknown): string =>
  typeof c === "string" ? c : Array.isArray(c) ? c.map((p: { text?: string }) => p?.text ?? "").join(" ") : "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class MockChat implements ChatAdapter {
  readonly name = "mock";
  calls = 0;
  configured() { return true; }

  preview(model: string, _o: Record<string, string>, body: UpstreamBody) {
    return { url: `mock://${model}/chat/completions`, method: "POST" as const, headers: { Authorization: "Bearer <pooled key>", "Content-Type": "application/json", "User-Agent": "hollow" }, body: { model, ...body } };
  }

  async chat(model: string, _o: Record<string, string>, body: UpstreamBody, signal: AbortSignal): Promise<Response> {
    this.calls++;
    if (model === "flaky") return new Response("mock host is down", { status: 503 });
    const last = [...body.messages].reverse().find((m) => m.role === "user");
    const said = textOf(last?.content);
    if (said.includes("[[fail-before]]")) throw new Error("connect ECONNREFUSED");
    const promptTokens = body.messages.reduce((n, m) => n + Math.ceil(textOf(m.content).length / 4) + 4, 0);
    const words = `echo: ${said.replace(/\[\[[a-z-]+\]\]/g, "").trim()}`.split(/\s+/).slice(0, Math.max(1, body.max_tokens));
    const created = Math.floor(Date.now() / 1000);
    const base = { id: "mock-1", object: "chat.completion.chunk", created, model, system_fingerprint: "fp_mock_host" };
    const toolCall = said.includes("[[tool]]") && body.tools?.length
      ? { id: "call_1", type: "function", function: { name: (body.tools[0] as { function: { name: string } }).function.name, arguments: '{"q":"x"}' } }
      : null;

    if (!body.stream) {
      return Response.json({
        id: "mock-1", object: "chat.completion", created, model, system_fingerprint: "fp_mock_host",
        choices: [{ index: 0, message: toolCall ? { role: "assistant", content: null, tool_calls: [toolCall] } : { role: "assistant", content: words.join(" ") }, finish_reason: toolCall ? "tool_calls" : "stop" }],
        usage: { prompt_tokens: promptTokens, completion_tokens: toolCall ? 10 : words.length, total_tokens: promptTokens + words.length },
      });
    }
    const enc = new TextEncoder();
    const slow = said.includes("[[slow]]");
    const failMid = said.includes("[[fail-mid]]");
    return new Response(
      new ReadableStream<Uint8Array>({
        async start(ctrl) {
          ctrl.enqueue(enc.encode(sse({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] })));
          if (toolCall) {
            ctrl.enqueue(enc.encode(sse({ ...base, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, ...toolCall }] }, finish_reason: null }] })));
          } else {
            for (let i = 0; i < words.length; i++) {
              if (signal.aborted) return;
              if (slow) await sleep(30);
              else if (failMid) await sleep(2); // let chunks reach the reader before the break
              if (failMid && i === 2) { ctrl.error(new Error("upstream reset")); return; }
              ctrl.enqueue(enc.encode(sse({ ...base, choices: [{ index: 0, delta: { content: (i ? " " : "") + words[i] }, finish_reason: null }] })));
            }
          }
          ctrl.enqueue(enc.encode(sse({ ...base, choices: [{ index: 0, delta: {}, finish_reason: toolCall ? "tool_calls" : "stop" }] })));
          ctrl.enqueue(enc.encode(sse({ ...base, choices: [], usage: { prompt_tokens: promptTokens, completion_tokens: toolCall ? 10 : words.length, total_tokens: promptTokens + words.length } })));
          ctrl.enqueue(enc.encode("data: [DONE]\n\n"));
          ctrl.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } },
    );
  }

  async embeddings(_model: string, input: string[]) {
    const vectors = input.map((s) => [...createHash("sha256").update(s).digest()].slice(0, 16).map((b) => (b - 128) / 128));
    return { vectors, tokens: input.reduce((n, s) => n + Math.ceil(s.length / 4), 0) };
  }
  async health() { return true; }
}
