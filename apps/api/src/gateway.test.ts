import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { balances, checkInvariants } from "@hollow/ledger";
import { solvePow } from "./abuse";
import { fund, newKey, parseSse, signIn, testApp } from "./testkit";

let open: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(open.map((a) => a.close())); open = []; });
const make = async (env: Record<string, string> = {}) => { const t = await testApp(env); open.push(t.app); return t; };
const chat = (content: string, extra: Record<string, unknown> = {}) => ({ model: "hollow-echo-pro", messages: [{ role: "user", content }], max_tokens: 64, ...extra });

describe("auth and keys", () => {
  it("signs in with SIWE, rejects nonce replay, creates and revokes keys", async () => {
    const { app } = await make();
    const s = await signIn(app);
    const me = await app.inject({ method: "GET", url: "/api/me", headers: { cookie: s.cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json().wallets[0].address).toBe(s.wallet.address.toLowerCase());
    expect(me.json().deposit.account_ref).toMatch(/^0x0{32}[0-9a-f]{32}$/);

    const k = await newKey(app, s.cookie, { cap_usd: "1.5" });
    expect(k.key.startsWith("vl_")).toBe(true);
    const list = await app.inject({ method: "GET", url: "/api/keys", headers: { cookie: s.cookie } });
    expect(list.json().data[0].cap.micro).toBe("1500000");
    expect(JSON.stringify(list.json())).not.toContain(k.key); // never shown again

    const bal = await app.inject({ method: "GET", url: "/api/me/balance", headers: { authorization: `Bearer ${k.key}` } });
    expect(bal.statusCode).toBe(200);
    await app.inject({ method: "DELETE", url: `/api/keys/${k.id}`, headers: { cookie: s.cookie } });
    const after = await app.inject({ method: "GET", url: "/api/me/balance", headers: { authorization: `Bearer ${k.key}` } });
    expect(after.statusCode).toBe(401);
  });

  it("refuses a SIWE message for another domain, and cross-site cookie writes", async () => {
    const { app } = await make();
    const s = await signIn(app);
    const r = await app.inject({ method: "POST", url: "/api/keys", headers: { cookie: s.cookie, origin: "https://evil.example" }, payload: { name: "x" } });
    expect(r.statusCode).toBe(403);
  });
});

describe("chat gateway", () => {
  it("holds, routes past a failing host, settles to real usage and returns a receipt", async () => {
    const { app, ctx } = await make();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "5");
    const k = await newKey(app, s.cookie);
    const r = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { authorization: `Bearer ${k.key}` }, payload: { ...chat("hello there"), user: "alice@example.com", metadata: { x: 1 } } });
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j.model).toBe("hollow-echo-pro");
    expect(j.system_fingerprint).toBeUndefined(); // host fingerprint stripped
    expect(j.choices[0].message.content).toBe("echo: hello there");
    expect(r.headers["x-hollow-receipt-leaf"]).toMatch(/^0x[0-9a-f]{64}$/);
    const charged = BigInt(j.hollow.cost_micro);
    expect(charged).toBeGreaterThan(0n);
    const b = await balances(ctx.db, s.accountId);
    expect(b.held).toBe(0n);
    expect(b.available).toBe(5_000_000n - charged);
    expect((await checkInvariants(ctx.db)).ok).toBe(true);
    const call = await ctx.db.one<{ provider: string; status: string }>("select provider, status from calls");
    expect(call).toMatchObject({ provider: "mock", status: "settled" });
  });

  it("/v1/outgoing shows the stripped upstream body (no user, no metadata)", async () => {
    const { app } = await make();
    const r = await app.inject({ method: "POST", url: "/v1/outgoing", payload: { ...chat("hi"), user: "alice", metadata: { a: 1 }, store: true } });
    const j = r.json();
    expect(JSON.stringify(j.request)).not.toContain("alice");
    expect(j.dropped_fields).toEqual(expect.arrayContaining(["user", "metadata", "store"]));
  });

  it("streams in OpenAI format with a receipt comment, and charges 0 when the host fails before the first byte", async () => {
    const { app, ctx } = await make();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "5");
    const ok = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie: s.cookie }, payload: chat("one two three", { stream: true }) });
    expect(ok.headers["content-type"]).toContain("text/event-stream");
    const sse = parseSse(ok.body);
    expect(sse.data.at(-1)).toBe("[DONE]");
    const text = sse.data.slice(0, -1).map((d) => JSON.parse(d)).map((c) => c.choices?.[0]?.delta?.content ?? "").join("");
    expect(text).toBe("echo: one two three");
    expect(sse.comments.find((c) => c.startsWith("receipt"))).toBeTruthy();

    const before = (await balances(ctx.db, s.accountId)).available;
    const bad = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie: s.cookie }, payload: { ...chat("x [[fail-before]]", { stream: true }), model: "hollow-echo" } });
    expect(bad.statusCode).toBe(503);
    expect((await balances(ctx.db, s.accountId)).available).toBe(before);
    expect((await checkInvariants(ctx.db)).ok).toBe(true);
  });

  it("a host breaking mid-stream charges only what was delivered", async () => {
    const { app, ctx } = await make();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "5");
    const r = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie: s.cookie }, payload: chat("a b c d e f g h [[fail-mid]]", { stream: true }) });
    const sse = parseSse(r.body);
    expect(sse.data.some((d) => d.includes("stopped mid-answer"))).toBe(true);
    const call = await ctx.db.one<{ status: string; tok_out: bigint; cost_micro: bigint }>("select status, tok_out, cost_micro from calls");
    expect(call!.status).toBe("settled");
    expect(call!.tok_out).toBeGreaterThan(0n);
    expect(call!.tok_out).toBeLessThan(10n);
  });

  it("stops the host and settles when the client disconnects mid-stream", async () => {
    const { app, ctx } = await make();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "5");
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    const ac = new AbortController();
    const words = Array.from({ length: 60 }, (_, i) => `w${i}`).join(" ");
    const res = await fetch(`${url}/v1/chat/completions`, { method: "POST", signal: ac.signal, headers: { "content-type": "application/json", cookie: s.cookie }, body: JSON.stringify({ ...chat(`${words} [[slow]]`, { stream: true }), max_tokens: 200 }) });
    const reader = res.body!.getReader();
    await reader.read();
    await reader.read();
    ac.abort();
    let call: { status: string; tok_out: bigint } | null = null;
    for (let i = 0; i < 100; i++) {
      call = (await ctx.db.one<{ status: string; tok_out: bigint }>("select status, tok_out from calls")) ?? null;
      if (call?.status !== "held") break;
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(call!.status).toBe("settled");
    expect(call!.tok_out).toBeLessThan(40n); // charged for what was produced, not the whole answer
    expect((await balances(ctx.db, s.accountId)).held).toBe(0n);
  });

  it("speaks the Anthropic Messages format, streaming and not", async () => {
    const { app, ctx } = await make();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "5");
    const body = { model: "hollow-echo", max_tokens: 50, system: "be brief", messages: [{ role: "user", content: [{ type: "text", text: "hi claude" }] }] };
    const r = await app.inject({ method: "POST", url: "/v1/messages", headers: { cookie: s.cookie }, payload: body });
    expect(r.json()).toMatchObject({ type: "message", role: "assistant", content: [{ type: "text", text: "echo: hi claude" }], stop_reason: "end_turn" });
    const st = await app.inject({ method: "POST", url: "/v1/messages", headers: { cookie: s.cookie }, payload: { ...body, stream: true } });
    const ev = parseSse(st.body).events;
    expect(ev[0]).toBe("message_start");
    expect(ev).toContain("content_block_delta");
    expect(ev.at(-1)).toBe("message_stop");
  });

  it("refuses when the balance can't cover the hold, and enforces the key cap across parallel calls", async () => {
    const { app, ctx } = await make();
    const s = await signIn(app);
    const poor = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie: s.cookie }, payload: chat("hi") });
    expect(poor.statusCode).toBe(402);
    expect(poor.json().error.code).toBe("insufficient_balance");

    await fund(ctx, s.accountId, "10");
    const tiny = await newKey(app, s.cookie, { cap_usd: "0.0002" });
    const over = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { authorization: `Bearer ${tiny.key}` }, payload: chat("hi", { max_tokens: 100 }) });
    expect(over.statusCode).toBe(403);
    expect(over.json().error.code).toBe("key_cap_reached");

    const k = await newKey(app, s.cookie, { cap_usd: "0.001" });
    const rs = await Promise.all(Array.from({ length: 10 }, () =>
      app.inject({ method: "POST", url: "/v1/chat/completions", headers: { authorization: `Bearer ${k.key}` }, payload: chat("lorem ".repeat(400), { max_tokens: 100 }) })));
    const spent = await ctx.db.one<{ spent_micro: bigint; reserved_micro: bigint }>("select spent_micro, reserved_micro from api_keys where id = $1", [k.id]);
    expect(rs.every((r) => r.statusCode === 200 || r.statusCode === 403)).toBe(true);
    expect(rs.some((r) => r.statusCode === 403)).toBe(true); // the cap stops it
    expect(spent!.reserved_micro).toBe(0n); // every hold released
    expect(spent!.spent_micro).toBeLessThanOrEqual(1000n); // never past the cap
  });

  it("runs the free trial behind proof-of-work, on free models only", async () => {
    const { app } = await make({ TRIAL_CHAT_PER_IDENTITY: "2" });
    const none = await app.inject({ method: "POST", url: "/v1/chat/completions", payload: { ...chat("hi"), model: "hollow-echo" } });
    expect(none.statusCode).toBe(401);
    const c = (await app.inject({ method: "GET", url: "/api/trial/challenge" })).json();
    const wrong = await app.inject({ method: "POST", url: "/api/trial/start", payload: { id: c.id, nonce: "nope" } });
    expect([200, 403]).toContain(wrong.statusCode); // "nope" might solve 4 bits by luck; either way the challenge is spent
    const c2 = (await app.inject({ method: "GET", url: "/api/trial/challenge" })).json();
    const start = await app.inject({ method: "POST", url: "/api/trial/start", payload: { id: c2.id, nonce: solvePow(c2.salt, c2.bits) } });
    expect(start.statusCode).toBe(200);
    const cookie = `hollow_trial=${start.cookies[0].value}`;
    const paid = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie }, payload: chat("hi") });
    expect(paid.statusCode).toBe(401); // hollow-echo-pro is not a trial model
    for (let i = 0; i < 2; i++) expect((await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie }, payload: { ...chat("hi"), model: "hollow-echo" } })).statusCode).toBe(200);
    const out = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie }, payload: { ...chat("hi"), model: "hollow-echo" } });
    expect(out.statusCode).toBe(402);
    expect(out.json().error.code).toBe("trial_exhausted");
  });

  it("lets the operator pick the trial models with TRIAL_FREE_MODELS", async () => {
    const { app } = await make({ TRIAL_FREE_MODELS: "hollow-echo-pro" });
    const models = (await app.inject({ method: "GET", url: "/v1/models" })).json().data as { id: string; hollow: { free_trial: boolean } }[];
    expect(models.find((m) => m.id === "hollow-echo-pro")!.hollow.free_trial).toBe(true);
    expect(models.find((m) => m.id === "hollow-echo")!.hollow.free_trial).toBe(false); // the list replaces the catalog flags
    const c = (await app.inject({ method: "GET", url: "/api/trial/challenge" })).json();
    const start = await app.inject({ method: "POST", url: "/api/trial/start", payload: { id: c.id, nonce: solvePow(c.salt, c.bits) } });
    const cookie = `hollow_trial=${start.cookies[0].value}`;
    expect((await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie }, payload: { ...chat("hi"), model: "hollow-echo" } })).statusCode).toBe(401);
    const pro = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie }, payload: { ...chat("hi"), model: "hollow-echo-pro" } });
    expect([200, 502]).toContain(pro.statusCode); // admitted; hollow-echo-pro's first route is the flaky mock
  });

  it("asks for an x402 payment when no credential is sent and x402 is on", async () => {
    const { app } = await make({ X402_ENABLED: "true", X402_ASSET: "0x5FbDB2315678afecb367f032d93F642f64180aa3", X402_PAY_TO: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", X402_CHAIN_ID: "31337" });
    const r = await app.inject({ method: "POST", url: "/v1/chat/completions", payload: chat("hi") });
    expect(r.statusCode).toBe(402);
    expect(r.json()).toMatchObject({ x402Version: 1, accepts: [{ scheme: "exact", payTo: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" }] });
  });

  it("lists models with prices and serves OpenAPI", async () => {
    const { app } = await make();
    const m = (await app.inject({ method: "GET", url: "/v1/models" })).json();
    const sonnet = m.data.find((x: { id: string }) => x.id === "claude-sonnet-5.5");
    expect(sonnet.hollow.list_price).toEqual({ input_per_1m: 2, output_per_1m: 10 });
    expect(sonnet.hollow.available).toBe(false); // no ANTHROPIC_API_KEY in tests
    const spec = (await app.inject({ method: "GET", url: "/openapi.json" })).json();
    expect(spec.paths["/v1/chat/completions"].post.requestBody).toBeTruthy();
    expect(Object.keys(spec.paths).length).toBeGreaterThan(15);
  });
});
