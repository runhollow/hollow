// Identity stripping. The upstream body is built from an ALLOW-LIST: anything else the caller sends
// (including OpenAI's `user` field, metadata, store, service_tier...) never leaves the gateway.
import type { Msg, UpstreamBody } from "./types";

const PASS = ["temperature", "top_p", "stop", "tools", "tool_choice", "response_format", "seed", "presence_penalty", "frequency_penalty"] as const;
const MSG_FIELDS = ["role", "content", "name", "tool_calls", "tool_call_id"] as const;

export function maxOutOf(body: Record<string, unknown>, cap: number) {
  const v = Number(body.max_tokens ?? body.max_completion_tokens ?? 4096);
  return Math.max(1, Math.min(Number.isFinite(v) ? Math.floor(v) : 4096, cap));
}

export function buildUpstreamBody(body: Record<string, unknown>, maxOut: number): UpstreamBody {
  const messages = (body.messages as Record<string, unknown>[]).map((m) => {
    const out: Record<string, unknown> = {};
    for (const k of MSG_FIELDS) if (m[k] !== undefined) out[k] = m[k];
    return out as Msg;
  });
  const b: UpstreamBody = { messages, max_tokens: maxOut, stream: body.stream === true };
  for (const k of PASS) if (body[k] !== undefined) (b as Record<string, unknown>)[k] = body[k];
  return b;
}

/** Fields a host adds that could fingerprint it or the request; removed from every chunk and reply. */
const HOST_FIELDS = ["system_fingerprint", "nvext", "x_groq", "provider", "service_tier", "prompt_logprobs", "kv_transfer_params"];

export function cleanChunk(j: Record<string, unknown>, modelId: string, id: string) {
  const out: Record<string, unknown> = { ...j, id, model: modelId };
  for (const k of HOST_FIELDS) delete out[k];
  return out;
}

/** Parse an SSE byte stream into `data:` payloads. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line.startsWith("data:")) yield line.slice(5).trim();
      }
    }
    if (buf.trim().startsWith("data:")) yield buf.trim().slice(5).trim();
  } finally {
    reader.releaseLock();
  }
}

export const sse = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
export const parseRoute = (ref: string) => {
  const [head, query = ""] = ref.split("?");
  const i = head.indexOf(":");
  return { adapter: head.slice(0, i), model: head.slice(i + 1), opts: Object.fromEntries(new URLSearchParams(query)) };
};
