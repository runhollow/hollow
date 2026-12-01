// Feature audit against a running dev stack: every model as a no-wallet guest (free trial), media jobs,
// embeddings, Sealed chat, transparency, receipts, and every web page. Prints one line per check.
//   node --import tsx scripts/audit-features.ts [--api http://127.0.0.1:8080] [--web http://localhost:3000] [--no-media]
// Real hosts are called, so chat and media checks spend a little of the configured provider credit.
import { createHash } from "node:crypto";
import { Hollow } from "@hollow/sdk";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1]! : d; };
const API = arg("--api", "http://127.0.0.1:8080");
const WEB = arg("--web", "http://localhost:3000");
const MEDIA = !process.argv.includes("--no-media");
type Row = { check: string; ok: boolean; ms: number; note: string };
const rows: Row[] = [];
const log = (r: Row) => { rows.push(r); console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.check.padEnd(34)} ${String(r.ms).padStart(6)}ms  ${r.note}`); };
async function check(name: string, fn: () => Promise<string>) {
  const t0 = Date.now();
  try { const note = await fn(); log({ check: name, ok: true, ms: Date.now() - t0, note: note.slice(0, 110) }); }
  catch (e) { log({ check: name, ok: false, ms: Date.now() - t0, note: String((e as Error).message ?? e).replace(/\s+/g, " ").slice(0, 160) }); }
}
const j = async (r: Response) => { const t = await r.text(); if (!r.ok) throw new Error(`HTTP ${r.status}: ${t.slice(0, 200)}`); return t ? JSON.parse(t) : {}; };

// ---------- trial cookie ----------
const zeros = (b: Buffer) => { let n = 0; for (const x of b) { if (x === 0) { n += 8; continue; } return n + Math.clz32(x) - 24; } return n; };
const ch = await j(await fetch(`${API}/api/trial/challenge`)) as { id: string; salt: string; bits: number };
let nonce = "";
for (let i = 0; ; i++) { const n = i.toString(36); if (zeros(createHash("sha256").update(ch.salt + n).digest()) >= ch.bits) { nonce = n; break; } }
const start = await fetch(`${API}/api/trial/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: ch.id, nonce }) });
await j(start);
const cookie = (start.headers.getSetCookie?.() ?? [start.headers.get("set-cookie") ?? ""]).map((c) => c.split(";")[0]).join("; ");
const H = { cookie, "content-type": "application/json" };
log({ check: "trial: puzzle + cookie", ok: !!cookie, ms: 0, note: `bits ${ch.bits}` });

const models = (await j(await fetch(`${API}/v1/models`))).data as { id: string; hollow: { kind: string; tier: string; free_trial: boolean; available: boolean } }[];
const notFree = models.filter((m) => !m.hollow.free_trial).map((m) => m.id);
log({ check: "catalog: every model free", ok: notFree.length === 0, ms: 0, note: notFree.length ? `paid: ${notFree.join(", ")}` : `${models.length} models` });

// ---------- chat, every anonymized model ----------
const withTimeout = (ms: number) => AbortSignal.timeout(ms);
for (const m of models.filter((x) => x.hollow.kind === "chat" && x.hollow.tier === "anonymized")) {
  await check(`chat: ${m.id}`, async () => {
    const r = await j(await fetch(`${API}/v1/chat/completions`, { method: "POST", headers: H, signal: withTimeout(75_000),
      body: JSON.stringify({ model: m.id, messages: [{ role: "user", content: "Reply with the single word: pong" }], max_tokens: 600, stream: false }) }));
    const text = r.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) throw new Error("empty reply");
    return JSON.stringify(text.trim());
  });
}
// streaming path once, the way the web app calls it
await check("chat stream: nemotron-3.5-lightning", async () => {
  const r = await fetch(`${API}/v1/chat/completions`, { method: "POST", headers: H, signal: withTimeout(60_000), body: JSON.stringify({ model: "nemotron-3.5-lightning", messages: [{ role: "user", content: "Count to three." }], max_tokens: 40, stream: true }) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${await r.text()}`);
  const body = await r.text();
  if (!body.includes("[DONE]")) throw new Error("no [DONE]");
  return `${body.split("\n").filter((l) => l.startsWith("data: {")).length} chunks, receipt ${body.includes(": receipt") ? "yes" : "no"}`;
});
await check("anthropic api: /v1/messages", async () => {
  const r = await j(await fetch(`${API}/v1/messages`, { method: "POST", headers: H, signal: withTimeout(60_000), body: JSON.stringify({ model: "claude-haiku-5.5", max_tokens: 30, messages: [{ role: "user", content: "Say hi" }] }) }));
  return JSON.stringify(r.content?.[0]?.text ?? r);
});

// ---------- embeddings ----------
for (const m of models.filter((x) => x.hollow.kind === "embedding")) {
  await check(`embeddings: ${m.id}`, async () => {
    const r = await j(await fetch(`${API}/v1/embeddings`, { method: "POST", headers: H, body: JSON.stringify({ model: m.id, input: "hello hollow" }) }));
    return `dim ${r.data?.[0]?.embedding?.length}`;
  });
}

// ---------- sealed ----------
const client = new Hollow({ baseUrl: API, headers: { cookie } });
for (const m of models.filter((x) => x.hollow.tier === "sealed")) {
  await check(`sealed: ${m.id}`, async () => {
    const att = await j(await fetch(`${API}/v1/sealed/attestation?model=${m.id}`));
    const r = await client.sealedChat(m.id, [{ role: "user", content: "hello sealed" }], att.trusted, 64);
    return JSON.stringify(r).slice(0, 100);
  });
}

// ---------- media ----------
if (MEDIA) {
  const prompts: Record<string, string> = { image: "a paper lantern over a still lake at dusk", video: "slow pan across sand dunes at sunset", audio: "short calm piano melody" };
  for (const m of models.filter((x) => ["image", "video", "audio"].includes(x.hollow.kind))) {
    await check(`media ${m.hollow.kind}: ${m.id}`, async () => {
      const job = await j(await fetch(`${API}/v1/media/generations`, { method: "POST", headers: H, body: JSON.stringify({ model: m.id, prompt: prompts[m.hollow.kind], ...(m.hollow.kind === "video" ? { seconds: 5 } : {}) }) }));
      const until = Date.now() + 6 * 60_000;
      let v = job;
      while (!["succeeded", "failed", "canceled"].includes(v.status) && Date.now() < until) { await new Promise((r) => setTimeout(r, 4000)); v = await j(await fetch(`${API}/v1/media/jobs/${job.id}`, { headers: H })); }
      if (v.status !== "succeeded") throw new Error(`job ${v.status}: ${v.error ?? "timed out"}`);
      const c = await fetch(`${API}${v.content_url}`, { headers: H });
      if (!c.ok) throw new Error(`content HTTP ${c.status}`);
      const b = Buffer.from(await c.arrayBuffer());
      return `${c.headers.get("content-type")} ${(b.length / 1024).toFixed(0)} KB`;
    });
  }
}

// ---------- transparency, status, trial status ----------
await check("outgoing preview", async () => { const r = await j(await fetch(`${API}/v1/outgoing`, { method: "POST", headers: H, body: JSON.stringify({ model: "minimax-m3.1-flash", messages: [{ role: "user", content: "hi" }], user: "me@example.com" }) })); return `dropped: ${JSON.stringify(r.dropped ?? r.removed ?? Object.keys(r))}`; });
await check("trial status", async () => { const r = await j(await fetch(`${API}/api/trial/status`, { headers: H })); return `chat_left ${r.chat_left}, media_left ${r.media_left}, budget ${JSON.stringify(r.shared_budget)}`; });
await check("status", async () => { const r = await fetch(`${API}/status`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return (await r.text()).slice(0, 90); });

// ---------- web pages ----------
const PAGES = ["/", "/classic", "/chat", "/try", "/models", "/docs", "/proof", "/status", "/signin", "/console", "/app", "/app/playground", "/app/sealed", "/app/media", "/app/models", "/app/keys", "/app/credit", "/app/deposit", "/app/withdraw", "/app/usage", "/app/logs", "/app/ledger", "/app/activity", "/app/proof", "/app/rewards", "/app/orgs", "/app/webhooks", "/app/settings", "/app/admin"];
for (const p of PAGES) await check(`page ${p}`, async () => { const r = await fetch(WEB + p, { redirect: "manual", signal: withTimeout(90_000) }); if (r.status >= 400) throw new Error(`HTTP ${r.status}`); return `HTTP ${r.status}`; });

const bad = rows.filter((r) => !r.ok);
console.log(`\n${rows.length - bad.length}/${rows.length} passed${bad.length ? `; failed: ${bad.map((b) => b.check).join(", ")}` : ""}`);
