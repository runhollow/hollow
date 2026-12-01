// Phase 4 + 5: media jobs through the worker (incl. a worker dying mid-job), signed webhooks, epoch trees,
// receipt proofs and staking rewards.
import { afterEach, describe, expect, it } from "vitest";
import { createServer } from "node:http";
import type { FastifyInstance } from "fastify";
import type { Hex } from "viem";
import { balances, checkInvariants } from "@hollow/ledger";
import { claim, runOnce } from "@hollow/queue";
import { silentLogger } from "@hollow/shared";
import { REWARD_TYPES, standardLeaf, verifyProof } from "@hollow/chain";
import { verifyWebhook, jobWebhookSecret, type Ctx } from "@hollow/app-api";
import { buildEpochs, workerHandlers } from "@hollow/app-worker";
import { signerHandlers } from "@hollow/app-signer";
import { privateKeyToAccount } from "viem/accounts";
import { fund, signIn, testApp } from "../apps/api/src/testkit";

let open: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(open.map((a) => a.close())); open = []; });
async function setup(env: Record<string, string> = {}) {
  const t = await testApp(env);
  open.push(t.app);
  const handlers = workerHandlers({ db: t.ctx.db, cfg: t.ctx.cfg, router: t.ctx.router, storage: t.ctx.storage, log: silentLogger, billing: t.ctx.billing });
  const work = async () => { let n = 0; while (await runOnce({ db: t.ctx.db, handlers })) n++; return n; };
  return { ...t, handlers, work };
}
const gen = (app: FastifyInstance, cookie: string, prompt: string, extra: Record<string, unknown> = {}) =>
  app.inject({ method: "POST", url: "/v1/media/generations", headers: { cookie }, payload: { model: "hollow-image", prompt, ...extra } });

describe("media jobs", () => {
  it("holds, generates, charges on success, and the download works exactly once", async () => {
    const { app, ctx, work } = await setup();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "1");
    const r = await gen(app, s.cookie, "a red fox");
    expect(r.statusCode).toBe(202);
    const { id } = r.json();
    expect((await balances(ctx.db, s.accountId)).held).toBe(4000n);
    await work();
    const job = (await app.inject({ method: "GET", url: `/v1/media/jobs/${id}`, headers: { cookie: s.cookie } })).json();
    expect(job).toMatchObject({ status: "succeeded", progress: 100 });
    expect(await balances(ctx.db, s.accountId)).toMatchObject({ available: 996_000n, held: 0n });

    const dl = await app.inject({ method: "GET", url: `/v1/media/jobs/${id}/content`, headers: { cookie: s.cookie } });
    expect(dl.statusCode).toBe(200);
    expect(dl.headers["content-type"]).toBe("image/png");
    expect((await app.inject({ method: "GET", url: `/v1/media/jobs/${id}/content`, headers: { cookie: s.cookie } })).statusCode).toBe(410);
    expect(await ctx.storage.get(id)).toBeNull(); // deleted after delivery
    const other = await signIn(app);
    expect((await app.inject({ method: "GET", url: `/v1/media/jobs/${id}`, headers: { cookie: other.cookie } })).statusCode).toBe(404);
  });

  it("a worker dying mid-job: another worker finishes it and the user is charged once", async () => {
    const { app, ctx, work } = await setup();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "1");
    const { id } = (await gen(app, s.cookie, "a cat")).json();
    const grabbed = await claim(ctx.db, ["media.generate"], 1, 900); // worker A takes it ... and dies
    expect(grabbed).toHaveLength(1);
    await ctx.db.query("update media_jobs set status = 'running', progress = 50 where id = $1", [id]);
    expect(await work()).toBe(0); // still locked
    await ctx.db.query("update queue_jobs set locked_until = now() - interval '1 second'");
    await work();
    expect((await ctx.db.one<{ status: string }>("select status from media_jobs where id = $1", [id]))!.status).toBe("succeeded");
    const calls = await ctx.db.query<{ status: string; cost_micro: bigint }>("select status, cost_micro from calls");
    expect(calls).toEqual([{ status: "settled", cost_micro: 4000n }]);
    expect((await checkInvariants(ctx.db)).ok).toBe(true);
  });

  it("failed and crashing jobs charge nothing", async () => {
    const { app, ctx, work } = await setup();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "1");
    await gen(app, s.cookie, "x [[fail]]");
    await gen(app, s.cookie, "y [[crash]]");
    for (let i = 0; i < 5; i++) { await work(); await ctx.db.query("update queue_jobs set run_at = now() where status = 'pending'"); }
    const jobs = await ctx.db.query<{ status: string }>("select status from media_jobs");
    expect(jobs.map((j) => j.status)).toEqual(["failed", "failed"]);
    expect(await balances(ctx.db, s.accountId)).toMatchObject({ available: 1_000_000n, held: 0n });
  });

  it("delivers a signed webhook when the job finishes", async () => {
    const { app, ctx, work } = await setup();
    const got: { sig: string; body: string }[] = [];
    const srv = createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { got.push({ sig: String(req.headers["hollow-signature"]), body: b }); res.end("ok"); }); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as { port: number }).port;
    try {
      const s = await signIn(app);
      await fund(ctx, s.accountId, "1");
      await gen(app, s.cookie, "a bird", { webhook_url: `http://127.0.0.1:${port}/hook` });
      await work();
      expect(got).toHaveLength(1);
      expect(JSON.parse(got[0].body)).toMatchObject({ type: "job.succeeded" });
      expect(verifyWebhook(jobWebhookSecret(ctx.cfg.SESSION_SECRET, s.accountId), got[0].sig, got[0].body)).toBe(true);
      expect(verifyWebhook("whsec_wrong", got[0].sig, got[0].body)).toBe(false);
    } finally {
      srv.close();
    }
  });

  it("refuses private webhook targets in production-like checks", async () => {
    const { app, ctx } = await setup();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "1");
    const r = await gen(app, s.cookie, "z", { webhook_url: "https://169.254.169.254/latest/meta-data" });
    expect(r.statusCode).toBe(400);
  });
});

describe("epochs, receipts and rewards", () => {
  async function callOnce(ctx: Ctx, app: FastifyInstance, cookie: string) {
    const r = await app.inject({ method: "POST", url: "/v1/chat/completions", headers: { cookie }, payload: { model: "hollow-echo", messages: [{ role: "user", content: "hi" }], max_tokens: 10 } });
    return r.json().hollow.call_id as string;
  }

  it("builds the receipts tree, proves a call against the root, and anchors it via the signer", async () => {
    const { app, ctx } = await setup({ EPOCH_SECONDS: "60" });
    const s = await signIn(app);
    await fund(ctx, s.accountId, "1");
    const ids = [await callOnce(ctx, app, s.cookie), await callOnce(ctx, app, s.cookie), await callOnce(ctx, app, s.cookie)];
    const built = await buildEpochs(ctx.db, ctx.cfg, silentLogger, Date.now() + 5 * 60_000);
    expect(built.length).toBeGreaterThanOrEqual(1);

    const rc = (await app.inject({ method: "GET", url: `/api/receipts/${ids[1]}`, headers: { cookie: s.cookie } })).json();
    expect(rc.epoch_status).toBe("built");
    expect(verifyProof(rc.leaf, rc.proof, rc.root)).toBe(true);
    expect(verifyProof(rc.leaf, rc.proof, ("0x" + "00".repeat(32)) as Hex)).toBe(false);

    const writes: { functionName: string; args: readonly unknown[] }[] = [];
    const signer = signerHandlers({
      db: ctx.db, cfg: { ...ctx.cfg, chains: [{ id: 31337, name: "x", rpcs: [], confirmations: 1, chunk: 10, contracts: { anchor: "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318" }, stables: [] }] },
      key: privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"), writer: { write: async (_c, req) => { writes.push(req); return "0xabc"; } }, log: silentLogger,
    });
    while (await runOnce({ db: ctx.db, handlers: signer }));
    expect(writes[0]).toMatchObject({ functionName: "anchor" });
    expect(writes[0].args[1]).toBe(rc.root);
    const epochs = (await app.inject({ method: "GET", url: "/api/epochs" })).json();
    expect(epochs.data[0].anchor_tx).toBe("0xabc");
  });

  it("splits the rewards pool by time-weighted stake and serves claim proofs", async () => {
    const { app, ctx } = await setup({ EPOCH_SECONDS: "60", REWARDS_POOL_USD_PER_EPOCH: "10", REWARDS_MIN_STAKE_TOKENS: "100", REWARDS_MAX_SHARE_BPS: "10000" });
    const a = await signIn(app);
    const b = await signIn(app);
    await fund(ctx, a.accountId, "1");
    await callOnce(ctx, app, a.cookie);
    const epoch = BigInt(Math.floor(Date.now() / 60_000));
    const start = Number(epoch) * 60;
    const stake = async (addr: string, t: number, tokens: bigint) =>
      ctx.db.query("insert into stake_events (chain_id, tx_hash, log_index, block_number, block_time, address, delta) values (31337, $1, 0, 1, $2, $3, $4)",
        [`0x${Math.random().toString(16).slice(2)}`, t, addr.toLowerCase(), (tokens * 10n ** 18n).toString()]);
    await stake(a.wallet.address, start - 100, 1000n); // staked the whole epoch
    await stake(b.wallet.address, start + 59, 50_000n); // 50x the stake, but only for 1 of 60 seconds // staked one second before the end: snapshot gaming
    await buildEpochs(ctx.db, ctx.cfg, silentLogger, Date.now() + 5 * 60_000);

    const ra = (await app.inject({ method: "GET", url: "/api/rewards", headers: { cookie: a.cookie } })).json().data[0];
    const rb = (await app.inject({ method: "GET", url: "/api/rewards", headers: { cookie: b.cookie } })).json().data[0];
    expect(BigInt(ra.amount.micro)).toBeGreaterThan(BigInt(rb.amount.micro)); // TWAB beats the last-second whale
    const leaf = standardLeaf(REWARD_TYPES, [BigInt(ra.epoch), ra.address, BigInt(ra.amount.micro)]);
    expect(verifyProof(leaf, ra.proof, ra.root)).toBe(true);
    expect(ra.claim_tx).toBeNull(); // no rewards contract configured in this test
  });
});
