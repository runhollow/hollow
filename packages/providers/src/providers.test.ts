import { describe, expect, it } from "vitest";
import { MagicHourMedia, magicHourBody, NvidiaMedia, nvidiaImageBody, withRouteOpts } from "./index";
import { AnthropicChat, buildUpstreamBody, CircuitBreaker, cleanChunk, MockChat, OpenAICompatChat, ProviderRouter, toAnthropicParams, type ChatAdapter } from "./index";
import { chatCost, chatHold, estimateInputTokens, SEED, type Model } from "@hollow/pricing";

describe("identity stripping", () => {
  it("builds the upstream body from an allow-list and strips host fingerprints from replies", () => {
    const b = buildUpstreamBody({ model: "x", messages: [{ role: "user", content: "hi", extra: 1 }], user: "alice", metadata: { a: 1 }, store: true, temperature: 0.3 }, 100);
    expect(b).toEqual({ messages: [{ role: "user", content: "hi" }], max_tokens: 100, stream: false, temperature: 0.3 });
    expect(cleanChunk({ id: "up-1", model: "host/model", system_fingerprint: "fp", choices: [] }, "hollow-x", "chatcmpl-1")).toEqual({ id: "chatcmpl-1", model: "hollow-x", choices: [] });
  });
});

describe("Anthropic mapping", () => {
  it("drops sampling params, maps tools and forced tool choice to auto, applies effort", () => {
    const p = toAnthropicParams("claude-sonnet-5-5", { effort: "medium" }, {
      messages: [{ role: "system", content: "be brief" }, { role: "user", content: "hi" }, { role: "assistant", content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "f", arguments: '{"a":1}' } }] }, { role: "tool", content: "42", tool_call_id: "t1" }],
      max_tokens: 50, stream: false, temperature: 0.9, top_p: 0.5, tools: [{ type: "function", function: { name: "f", parameters: { type: "object" } } }], tool_choice: "required",
    });
    expect(p).not.toHaveProperty("temperature");
    expect(p).not.toHaveProperty("top_p");
    expect(p.system).toBe("be brief");
    expect(p.tool_choice).toEqual({ type: "auto" });
    expect(p.output_config).toEqual({ effort: "medium" });
    expect(p.messages[1]).toMatchObject({ role: "assistant", content: [{ type: "tool_use", id: "t1", name: "f", input: { a: 1 } }] });
    expect(p.messages[2]).toMatchObject({ role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "42" }] });
  });

  it("previews the server-side fallback beta for fallbacks=default routes, with the pooled key masked", () => {
    const pv = new AnthropicChat("sk-real").preview("claude-opus-5-5", { effort: "medium", fallbacks: "default" }, { messages: [{ role: "user", content: "hi" }], max_tokens: 10, stream: false });
    expect(JSON.stringify(pv)).not.toContain("sk-real");
    expect(pv.headers["anthropic-beta"]).toBeTruthy();
    expect(pv.body).toMatchObject({ fallbacks: "default", model: "claude-opus-5-5" });
  });
});

describe("router", () => {
  it("falls back before the first byte and opens the circuit after repeated failures", async () => {
    const r = new ProviderRouter({ mock: new MockChat() }, {}, {}, { threshold: 2, cooldownMs: 60_000 });
    const body = { messages: [{ role: "user", content: "hi" }], max_tokens: 5, stream: false };
    for (let i = 0; i < 3; i++) {
      const out = await r.chat(["mock:flaky", "mock:echo"], body, new AbortController().signal);
      expect(out.route).toBe("mock:echo");
    }
    expect(r.breaker.isOpen("mock:flaky")).toBe(true);
    expect(r.available(["mock:flaky"])).toBeUndefined();
  });

  it("does not retry 4xx on another host (the request itself is wrong)", async () => {
    let calls = 0;
    const bad: ChatAdapter = { name: "bad", configured: () => true, preview: () => ({ url: "", method: "POST", headers: {}, body: {} }), chat: async () => { calls++; return new Response("bad request", { status: 400 }); } };
    const r = new ProviderRouter({ bad, mock: new MockChat() }, {}, {});
    const out = await r.chat(["bad:x", "mock:echo"], { messages: [], max_tokens: 1, stream: false }, new AbortController().signal);
    expect(out.response.status).toBe(400);
    expect(calls).toBe(1);
  });

  it("fails a stream fast when the host sends no headers, but never cuts a stream that has started", async () => {
    const { createServer } = await import("node:http");
    const srv = createServer((req, res) => {
      if (req.url!.startsWith("/hang")) return; // accepts the request, never answers
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: {}\n\n");
      setTimeout(() => res.end("data: [DONE]\n\n"), 400); // slow body: longer than both limits below
    });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    const body = { messages: [{ role: "user" as const, content: "hi" }], max_tokens: 5, stream: true };
    try {
      const hang = new OpenAICompatChat(`${base}/hang`, "k", 60_000, 150);
      const t0 = Date.now();
      await expect(hang.chat("m", {}, body, new AbortController().signal)).rejects.toThrow();
      expect(Date.now() - t0).toBeLessThan(2000);

      const r = new ProviderRouter({ openai: hang }, {}, {}, { threshold: 1 });
      expect((await r.chat(["openai:m"], body, new AbortController().signal)).response.status).toBe(502);
      expect(r.breaker.isOpen("openai:m")).toBe(true);

      const slow = new OpenAICompatChat(base, "k", 100, 150);
      const res = await slow.chat("m", {}, body, new AbortController().signal);
      expect(await res.text()).toContain("[DONE]");
    } finally {
      srv.closeAllConnections();
      srv.close();
    }
  });

  it("half-opens after the cooldown", () => {
    let now = 0;
    const b = new CircuitBreaker(1, 1000, () => now);
    b.failure("k");
    expect(b.allow("k")).toBe(false);
    now = 1500;
    expect(b.allow("k")).toBe(true); // one trial request
    expect(b.allow("k")).toBe(false); // only one at a time
    b.success("k");
    expect(b.allow("k")).toBe(true);
  });
});

describe("pricing", () => {
  const m = { ...SEED.find((s) => s.id === "claude-sonnet-5.5")!, price: { version: 1, inPer1m: 2_400_000n, outPer1m: 12_000_000n, unit: 0n, listInPer1m: null, listOutPer1m: null, listUnit: null, listSource: null } } as unknown as Model;
  it("rounds up and holds the worst case", () => {
    expect(chatCost(m.price, 1n, 0n)).toBe(3n); // 2.4 micro rounds up
    expect(chatCost(m.price, 1_000_000n, 1_000_000n)).toBe(14_400_000n);
    const hold = chatHold(m, 1000n, 500n, 2000);
    expect(hold).toBe(chatCost(m.price, 1200n, 500n));
    expect(chatHold(m, 1000n, 500n, 2000, 1000)).toBeLessThan(hold); // staking discount
  });
  it("counts tokens with a real tokenizer (CJK is not under-held)", () => {
    const cjk = estimateInputTokens([{ role: "user", content: "東京は日本の首都です。".repeat(20) }]);
    expect(cjk).toBeGreaterThan(BigInt(Math.ceil(("東京は日本の首都です。".repeat(20)).length / 4)));
  });
});

describe("NVIDIA image host", () => {
  const ok = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const run = async (f: () => Promise<Response>) => {
    const orig = globalThis.fetch; globalThis.fetch = f as typeof fetch;
    try { return await new NvidiaMedia("k").generate("black-forest-labs/flux.2-klein-4b", "image", "a lantern", 1, () => {}, new AbortController().signal); }
    finally { globalThis.fetch = orig; }
  };
  it("sends no seed field (the host rejects it) and decodes the base64 image", async () => {
    expect(nvidiaImageBody("black-forest-labs/flux.2-klein-4b", "x")).toEqual({ prompt: "x", width: 1024, height: 1024, steps: 4 });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const r = await run(ok({ artifacts: [{ base64: png.toString("base64"), finishReason: "SUCCESS" }] }));
    expect(r.mime).toBe("image/png");
    expect(r.file.equals(png)).toBe(true);
  });
  it("fails cleanly on a refused or filtered job, and marks 5xx retryable", async () => {
    await expect(run(ok({ detail: "bad" }, 422))).rejects.toThrow(/refused/);
    await expect(run(ok({ artifacts: [{ base64: "", finishReason: "CONTENT_FILTERED" }] }))).rejects.toThrow(/declined/);
    await expect(run(ok({}, 503))).rejects.toMatchObject({ retryable: true });
  });
  it("is unconfigured without a key", () => { expect(new NvidiaMedia("").configured()).toBe(false); });
});

describe("reasoning route options", () => {
  const b = { messages: [{ role: "user" as const, content: "hi" }], max_tokens: 700, stream: true };
  it("turns NVIDIA thinking off and leaves max_tokens alone", () => {
    expect(withRouteOpts(b, { thinking: "off" })).toMatchObject({ max_tokens: 700, chat_template_kwargs: { enable_thinking: false } });
  });
  it("adds a reasoning allowance and maps to max_completion_tokens for OpenAI", () => {
    const o = withRouteOpts(b, { effort: "minimal", maxparam: "completion", think: "1024" });
    expect(o).toMatchObject({ reasoning_effort: "minimal", max_completion_tokens: 1724 });
    expect(o).not.toHaveProperty("max_tokens");
  });
  it("adds nothing without options", () => { expect(withRouteOpts(b, {})).toEqual(b); });
});

describe("Magic Hour video", () => {
  it("asks for 480p ltx-2.5 with the prompt under style", () => {
    expect(magicHourBody("ltx-2.5", "a fox", 4)).toEqual({ model: "ltx-2.5", end_seconds: 4, resolution: "480p", aspect_ratio: "16:9", style: { prompt: "a fox" } });
  });
  it("keeps wan-2.2 at its 3 second minimum", () => { expect(magicHourBody("wan-2.2", "x", 1).end_seconds).toBe(3); });
  it("is unconfigured without a key and refuses images", async () => {
    const mh = new MagicHourMedia("");
    expect(mh.configured()).toBe(false);
    await expect(mh.generate("ltx-2.5", "image", "x", 1, () => {}, new AbortController().signal)).rejects.toThrow(/only makes videos/);
  });
  it("treats an unknown balance as enough, and a known short one as not", () => {
    const mh = new MagicHourMedia("k");
    expect(mh.affords("ltx-2.5", 4)).toBe(true);
    (mh as unknown as { credits: number }).credits = 50;
    expect(mh.affords("ltx-2.5", 4)).toBe(false);
    expect(mh.affords("ltx-2.5", 2)).toBe(true);
  });
});
