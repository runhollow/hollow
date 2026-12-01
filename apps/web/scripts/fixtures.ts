// Records real response bodies from an in-memory API, for the UI's types and its tests.
// The OpenAPI document has request schemas only (responses are untyped), so this is the ground truth.
// Run: node --import tsx apps/web/scripts/fixtures.ts
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { fund, newKey, signIn, testApp } from "../../api/src/testkit";

const admin = privateKeyToAccount(generatePrivateKey());
const { app, ctx } = await testApp({ ADMIN_ADDRESSES: admin.address });
const out: Record<string, unknown> = {};
const inject = async (name: string, method: string, url: string, headers: Record<string, string> = {}, payload?: unknown) => {
  const r = await app.inject({ method: method as "GET", url, headers, payload: payload as never });
  const ct = String(r.headers["content-type"] ?? "");
  out[name] = { status: r.statusCode, headers: Object.fromEntries(Object.entries(r.headers).filter(([k]) => k.startsWith("x-hollow"))), body: ct.includes("json") ? r.json() : r.body.slice(0, 1500) };
  return r;
};

const me = await signIn(app);
const ad = await signIn(app, admin);
await fund(ctx, me.accountId, "25");
const h = { cookie: me.cookie };
const key = await newKey(app, me.cookie, { name: "fixture" });

await inject("nonce", "GET", "/api/auth/nonce");
await inject("me", "GET", "/api/me", h);
await inject("balance", "GET", "/api/me/balance", h);
await inject("chat", "POST", "/v1/chat/completions", { authorization: `Bearer ${key.key}` }, { model: "hollow-echo-pro", messages: [{ role: "user", content: "hello" }], max_tokens: 20 });
await inject("chatStream", "POST", "/v1/chat/completions", h, { model: "hollow-echo", messages: [{ role: "user", content: "hello" }], max_tokens: 20, stream: true });
await inject("messages", "POST", "/v1/messages", h, { model: "hollow-echo", messages: [{ role: "user", content: "hello" }], max_tokens: 20 });
await inject("embeddings", "POST", "/v1/embeddings", h, { model: "hollow-embed", input: "hello" });
await inject("outgoing", "POST", "/v1/outgoing", {}, { model: "claude-sonnet-5.5", messages: [{ role: "user", content: "hi" }], user: "me@example.com", metadata: { team: "a" } });
await inject("ledger", "GET", "/api/me/ledger", h);
await inject("usage", "GET", "/api/me/usage", h);
const act = await inject("activity", "GET", "/api/me/activity", h);
const callId = (act.json() as { data: { call_id?: string; id?: string }[] }).data[0];
await inject("receipt", "GET", `/api/receipts/${callId?.call_id ?? callId?.id}`, h);
await inject("keys", "GET", "/api/keys", h);
await inject("keyCreate", "POST", "/api/keys", h, { name: "second" });
await inject("models", "GET", "/v1/models");
await inject("status", "GET", "/status");
await inject("trialStatus", "GET", "/api/trial/status");
await inject("trialChallenge", "GET", "/api/trial/challenge");
await inject("withdrawals", "GET", "/api/withdrawals", h);
await inject("withdrawCreate", "POST", "/api/withdrawals", h, { amount: "1", token: "USDC", chain_id: 31337, to: me.wallet.address });
await inject("epochs", "GET", "/api/epochs", h);
await inject("rewards", "GET", "/api/rewards", h);
const media = await inject("mediaCreate", "POST", "/v1/media/generations", h, { model: "hollow-image", prompt: "a fold of paper" });
const jobId = (media.json() as { id?: string }).id;
if (jobId) await inject("mediaJob", "GET", `/v1/media/jobs/${jobId}`, h);
const org = await inject("orgCreate", "POST", "/api/orgs", h, { name: "Fixture Labs" });
const orgId = (org.json() as { id?: string; org?: { id: string } }).id ?? (org.json() as { org?: { id: string } }).org?.id;
await inject("orgs", "GET", "/api/orgs", h);
if (orgId) await inject("members", "GET", `/api/orgs/${orgId}/members`, h);
await inject("webhookCreate", "POST", "/api/webhooks", h, { url: "https://example.com/hook", events: ["job.succeeded"] });
await inject("webhooks", "GET", "/api/webhooks", h);
await inject("attestation", "GET", "/v1/sealed/attestation?model=hollow-sealed-echo");
await inject("adminOverview", "GET", "/api/admin/overview", { cookie: ad.cookie });
await inject("adminDeposits", "GET", "/api/admin/deposits", { cookie: ad.cookie });
await inject("adminInflows", "GET", "/api/admin/inflows", { cookie: ad.cookie });
await inject("adminDead", "GET", "/api/admin/queue/dead", { cookie: ad.cookie });
await inject("adminAudit", "GET", "/api/admin/audit", { cookie: ad.cookie });
await inject("error401", "GET", "/api/me");
await inject("error400", "POST", "/api/keys", h, { name: "" });

await app.close();
const file = fileURLToPath(new URL("../src/lib/api/fixtures.json", import.meta.url));
writeFileSync(file, JSON.stringify(out, null, 2));
console.log("wrote", file, Object.keys(out).length, "responses");
