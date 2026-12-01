// Phase 6 + 7: x402 pay-per-request, orgs and roles, the admin API, the Sealed tier, and the SDK end to end.
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { encodePayment, TRANSFER_WITH_AUTH_TYPES, type PaymentPayload } from "@hollow/chain";
import { accountByAddress, balances, checkInvariants } from "@hollow/ledger";
import { runOnce } from "@hollow/queue";
import { silentLogger } from "@hollow/shared";
import { signerHandlers } from "@hollow/app-signer";
import { buildEpochs } from "@hollow/app-worker";
import { Hollow, verifyReceipt } from "@hollow/sdk";
import { trustedTee } from "../apps/api/src/routes/sealed";
import { fund, newKey, signIn, testApp } from "../apps/api/src/testkit";

let open: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(open.map((a) => a.close())); open = []; });
const make = async (env: Record<string, string> = {}) => { const t = await testApp(env); open.push(t.app); return t; };
const chat = { model: "hollow-echo", messages: [{ role: "user", content: "hi" }], max_tokens: 20 };

const ASSET = "0x5FbDB2315678afecb367f032d93F642f64180aa3" as Hex;
const PAY_TO = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" as Hex;
const X402 = { X402_ENABLED: "true", X402_ASSET: ASSET, X402_PAY_TO: PAY_TO, X402_CHAIN_ID: "31337" };

async function payment(value: bigint, nonce: Hex = `0x${"ab".repeat(32)}`) {
  const payer = privateKeyToAccount(generatePrivateKey());
  const now = Math.floor(Date.now() / 1000);
  const authorization = { from: payer.address, to: PAY_TO, value: value.toString(), validAfter: "0", validBefore: String(now + 600), nonce };
  const signature = await payer.signTypedData({
    domain: { name: "USD Coin", version: "2", chainId: 31337, verifyingContract: ASSET }, types: TRANSFER_WITH_AUTH_TYPES, primaryType: "TransferWithAuthorization",
    message: { ...authorization, value, validAfter: 0n, validBefore: BigInt(now + 600) },
  });
  const p: PaymentPayload = { x402Version: 1, scheme: "exact", network: "hardhat", payload: { signature, authorization } };
  return { payer, header: encodePayment(p) };
}

describe("x402", () => {
  it("pays per request with a signed EIP-3009 authorization; replays are refused; the signer settles it", async () => {
    const { app, ctx } = await make(X402);
    const { payer, header } = await payment(1_000_000n); // 1 USDC
    const r = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { "x-payment": header }, payload: chat });
    expect(r.statusCode).toBe(200);
    const resp = JSON.parse(Buffer.from(String(r.headers["x-payment-response"]), "base64").toString());
    expect(resp).toMatchObject({ success: true, payer: payer.address });
    const acct = (await accountByAddress(ctx.db, payer.address))!;
    const b = await balances(ctx.db, acct.id);
    expect(b.available).toBe(1_000_000n - BigInt(r.json().hollow.cost_micro)); // the rest stays on the wallet's account

    const again = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { "x-payment": header }, payload: chat });
    expect(again.statusCode).toBe(402);
    expect(again.json().error).toContain("already used");

    const writes: { functionName: string }[] = [];
    const signer = signerHandlers({ db: ctx.db, cfg: ctx.cfg, key: privateKeyToAccount(generatePrivateKey()), writer: { write: async (_c, req) => { writes.push(req); return "0x1"; } }, log: silentLogger });
    await runOnce({ db: ctx.db, handlers: signer });
    expect(writes[0].functionName).toBe("transferWithAuthorization");
  });

  it("rejects underpaying or wrongly addressed payments, and reverses the credit if settlement reverts", async () => {
    const { app, ctx } = await make(X402);
    const low = await payment(1000n); // $0.001 < $0.05 minimum
    expect((await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { "x-payment": low.header }, payload: chat })).statusCode).toBe(402);

    const { payer, header } = await payment(500_000n, `0x${"cd".repeat(32)}`);
    expect((await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { "x-payment": header }, payload: chat })).statusCode).toBe(200);
    const signer = signerHandlers({ db: ctx.db, cfg: ctx.cfg, key: privateKeyToAccount(generatePrivateKey()), writer: { write: async () => { throw new Error("execution reverted: FiatTokenV2: invalid signature"); } }, log: silentLogger });
    await runOnce({ db: ctx.db, handlers: signer });
    const acct = (await accountByAddress(ctx.db, payer.address))!;
    expect((await balances(ctx.db, acct.id)).available).toBe(0n);
    expect((await ctx.db.one<{ status: string }>("select status from deposits"))!.status).toBe("rejected");
    expect((await checkInvariants(ctx.db)).ok).toBe(true);
  });
});

describe("orgs", () => {
  it("members spend the org balance within their role", async () => {
    const { app, ctx } = await make();
    const owner = await signIn(app);
    const dev = await signIn(app);
    const viewer = await signIn(app);
    const org = (await app.inject({ method: "POST", url: "/api/orgs", headers: { cookie: owner.cookie }, payload: { name: "Acme" } })).json();
    await fund(ctx, org.id, "3");
    for (const [w, role] of [[dev, "developer"], [viewer, "viewer"]] as const)
      expect((await app.inject({ method: "POST", url: `/api/orgs/${org.id}/members`, headers: { cookie: owner.cookie }, payload: { address: w.wallet.address, role } })).statusCode).toBe(200);

    const asOrg = (c: string) => ({ cookie: c, "x-hollow-account": org.id });
    const k = await app.inject({ method: "POST", url: "/api/keys", headers: asOrg(dev.cookie), payload: { name: "ci" } });
    expect(k.statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/api/keys", headers: asOrg(viewer.cookie), payload: { name: "nope" } })).statusCode).toBe(403);
    const r = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { authorization: `Bearer ${k.json().key}` }, payload: chat });
    expect(r.statusCode).toBe(200);
    expect((await balances(ctx.db, org.id)).available).toBe(3_000_000n - BigInt(r.json().hollow.cost_micro));
    expect((await balances(ctx.db, dev.accountId)).available).toBe(0n);

    // removing the developer kills the keys they made for the org
    await app.inject({ method: "DELETE", url: `/api/orgs/${org.id}/members/${dev.accountId}`, headers: { cookie: owner.cookie } });
    expect((await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { authorization: `Bearer ${k.json().key}` }, payload: chat })).statusCode).toBe(401);
    expect((await app.inject({ method: "DELETE", url: `/api/orgs/${org.id}/members/${owner.accountId}`, headers: { cookie: owner.cookie } })).statusCode).toBe(409);
  });
});

describe("admin", () => {
  it("is limited to admin wallets, versions prices, approves reviewed deposits and audits everything", async () => {
    const wallet = privateKeyToAccount(generatePrivateKey());
    const { app, ctx } = await make({ ADMIN_ADDRESSES: wallet.address });
    const adm = await signIn(app, wallet);
    const user = await signIn(app);
    expect((await app.inject({ method: "GET", url: "/api/admin/overview", headers: { cookie: user.cookie } })).statusCode).toBe(403);
    const ov = (await app.inject({ method: "GET", url: "/api/admin/overview", headers: { cookie: adm.cookie } })).json();
    expect(ov.ledger.ok).toBe(true);

    const pr = await app.inject({ method: "POST", url: "/api/admin/models/hollow-echo/prices", headers: { cookie: adm.cookie }, payload: { input_per_1m_usd: "0.1" } });
    expect(pr.json().version).toBe(2);
    const m = (await app.inject({ method: "GET", url: "/v1/models" })).json().data.find((x: { id: string }) => x.id === "hollow-echo");
    expect(m.hollow.price.input_per_1m).toBe(0.1);

    await ctx.db.query(`insert into deposits (chain_id, tx_hash, log_index, block_number, block_hash, token, symbol, amount_raw, usd_micro, path, account_id, status)
      values (31337, '0xdead', 0, 1, '0x', '0xtoken', 'HOLLOW', 1000, 0, 'hd', $1, 'review')`, [user.accountId]);
    const dep = (await app.inject({ method: "GET", url: "/api/admin/deposits", headers: { cookie: adm.cookie } })).json().data[0];
    expect((await app.inject({ method: "POST", url: `/api/admin/deposits/${dep.id}/approve`, headers: { cookie: adm.cookie }, payload: { usd: "42" } })).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: `/api/admin/deposits/${dep.id}/approve`, headers: { cookie: adm.cookie }, payload: { usd: "42" } })).statusCode).toBe(409);
    expect((await balances(ctx.db, user.accountId)).available).toBe(42_000_000n);
    const log = (await app.inject({ method: "GET", url: "/api/admin/audit", headers: { cookie: adm.cookie } })).json().data.map((x: { action: string }) => x.action);
    expect(log).toEqual(expect.arrayContaining(["model.price", "deposit.approve"]));
  });
});

describe("sealed tier and SDK", () => {
  it("SDK: sealed chat end to end (attestation checked, request encrypted, usage signature verified)", async () => {
    const { app, ctx } = await make();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "2");
    const { key } = await newKey(app, s.cookie);
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    const client = new Hollow({ baseUrl: url, apiKey: key });
    const out = await client.sealedChat("hollow-sealed-echo", [{ role: "user", content: "top secret" }], trustedTee(ctx));
    expect(out.message.content).toBe("sealed echo: top secret");
    expect(BigInt(out.receipt.cost_micro)).toBeGreaterThan(0n);
    // the gateway never had the plaintext: nothing it stored contains it
    const j = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
    const calls = j(await ctx.db.query("select * from calls")) + j(await ctx.db.query("select * from receipts"));
    expect(calls).not.toContain("top secret");
    await expect(client.sealedChat("hollow-sealed-echo", [{ role: "user", content: "x" }], { vendors: ["0x0000000000000000000000000000000000000001"], measurements: [] })).rejects.toThrow(/trusted vendor/);
    expect((await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { authorization: `Bearer ${key}` }, payload: { ...chat, model: "hollow-sealed-echo" } })).statusCode).toBe(400);
  });

  it("SDK: streams text, reads the receipt, and verifies it against the epoch root", async () => {
    const { app, ctx } = await make({ EPOCH_SECONDS: "60" });
    const s = await signIn(app);
    await fund(ctx, s.accountId, "2");
    const { key } = await newKey(app, s.cookie, { scopes: ["inference", "usage:read"] });
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    const client = new Hollow({ baseUrl: url, apiKey: key });
    let text = "";
    let receipt;
    for await (const ev of client.chatStream({ ...chat, messages: [{ role: "user", content: "stream me" }] })) {
      if (ev.type === "text") text += ev.text;
      if (ev.type === "receipt") receipt = ev.receipt;
    }
    expect(text).toBe("echo: stream me");
    expect(receipt!.leaf).toMatch(/^0x/);
    await buildEpochs(ctx.db, ctx.cfg, silentLogger, Date.now() + 5 * 60_000);
    const p = await client.proof(receipt!.call_id);
    expect(await verifyReceipt({ ...p, proof: p.proof!, root: p.root! })).toEqual({ ok: true });
    expect((await verifyReceipt({ ...p, proof: p.proof!, root: p.root!, fields: { ...p.fields, costMicro: "999999" } })).ok).toBe(false);
    // on-chain check against a (fake) anchor contract
    const chainClient = { readContract: async () => p.root! };
    expect((await verifyReceipt({ ...p, proof: p.proof!, root: p.root! }, { client: chainClient as never, anchor: "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318" })).ok).toBe(true);
  });

  it("exposes Prometheus metrics", async () => {
    const { app } = await make();
    await app.inject({ method: "GET", url: "/v1/models" });
    const m = await app.inject({ method: "GET", url: "/metrics" });
    expect(m.body).toContain("hollow_http_requests_total");
  });
});
