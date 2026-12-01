// Phase 3 end to end: FakeChain -> indexer -> ledger, and API -> signer -> voucher -> chain -> indexer.
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { privateKeyToAccount } from "viem/accounts";
import { parseUnits, type AbiEvent, type Hex } from "viem";
import {
  accountRef, depositAddressFromXpub, depositVaultAbi, FakeChain, recoverWithdrawalSigner, stakingTiersAbi, TRANSFER_EVENT,
  withdrawalGatewayAbi, xpubFromMnemonic,
} from "@hollow/chain";
import { balances, checkInvariants, getAccount } from "@hollow/ledger";
import { runOnce } from "@hollow/queue";
import { silentLogger } from "@hollow/shared";
import { indexOnce } from "@hollow/app-indexer";
import { signerHandlers, type ChainWriter } from "@hollow/app-signer";
import { fund, signIn, testApp } from "../apps/api/src/testkit";

const MNEMONIC = "test test test test test test test test test test test junk";
const C = {
  usdc: "0x5FbDB2315678afecb367f032d93F642f64180aa3", hollow: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  vault: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0", gateway: "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9",
  staking: "0x0165878A594ca255338adfa4d48449f69242Eb8F", rewards: "0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6", anchor: "0x8A791620dd6260079BF849Dc5567aDC3F2FdC318",
} as const;
const CHAIN = {
  id: 31337, name: "hardhat", rpcs: [], confirmations: 2, chunk: 50, startBlock: 1,
  contracts: { vault: C.vault, gateway: C.gateway, staking: C.staking, rewards: C.rewards, anchor: C.anchor },
  stables: [{ symbol: "USDC", address: C.usdc, decimals: 6 }],
  token: { symbol: "HOLLOW", address: C.hollow, decimals: 18, priceSource: "fixed:0.5" },
};
const ev = (abi: readonly unknown[], name: string) => (abi as AbiEvent[]).find((x) => x.type === "event" && x.name === name)!;
const DEPOSITED = ev(depositVaultAbi, "Deposited");
const WITHDRAWN = ev(withdrawalGatewayAbi, "Withdrawn");
const STAKED = ev(stakingTiersAbi, "Staked");
const SIGNER = privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80");
const OTHER = "0x90F79bf6EB2c4f870365E785982E1f101E93b906" as Hex;

let open: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(open.map((a) => a.close())); open = []; });

async function setup() {
  const t = await testApp({ CHAINS_JSON: JSON.stringify([CHAIN]), DEPOSIT_XPUB: xpubFromMnemonic(MNEMONIC), TOKEN_REVIEW_USD: "500" });
  open.push(t.app);
  const chain = new FakeChain(31337);
  const deps = { db: t.ctx.db, cfg: t.ctx.cfg, chain: t.ctx.cfg.chains[0], reader: chain, log: silentLogger, tokenPrice: async () => 500_000n };
  const indexAll = async () => { while (await indexOnce(deps)); };
  return { ...t, chain, deps, indexAll };
}

describe("indexer", () => {
  it("credits vault, HD and priced token deposits only after confirmations; parks the rest", async () => {
    const { app, ctx, chain, indexAll } = await setup();
    const s = await signIn(app);
    const acct = (await getAccount(ctx.db, s.accountId))!;
    const hdAddr = depositAddressFromXpub(ctx.cfg.DEPOSIT_XPUB, acct.hd_index!);

    chain.emit(C.usdc, TRANSFER_EVENT, { from: OTHER, to: C.vault, value: 25_000_000n }, "0x" + "a1".repeat(32) as Hex)
      .emit(C.vault, DEPOSITED, { accountRef: accountRef(s.accountId), token: C.usdc, from: OTHER, amount: 25_000_000n }, "0x" + "a1".repeat(32) as Hex)
      .emit(C.usdc, TRANSFER_EVENT, { from: OTHER, to: C.vault, value: 7_000_000n }) // sent straight to the vault: no account
      .emit(C.usdc, TRANSFER_EVENT, { from: OTHER, to: hdAddr, value: 3_000_000n }) // HD path
      .emit(C.hollow, TRANSFER_EVENT, { from: OTHER, to: hdAddr, value: parseUnits("100", 18) }) // $50 at $0.5
      .emit(C.hollow, TRANSFER_EVENT, { from: OTHER, to: hdAddr, value: parseUnits("2000", 18) }); // $1000: review
    chain.mine();
    await indexAll();
    expect((await balances(ctx.db, s.accountId)).available).toBe(0n); // not confirmed yet

    chain.mine(2);
    await indexAll();
    expect((await balances(ctx.db, s.accountId)).available).toBe(78_000_000n); // 25 + 3 + 50
    const review = await ctx.db.query("select * from deposits where status = 'review'");
    expect(review).toHaveLength(1);
    const unknown = await ctx.db.query("select * from unknown_inflows");
    expect(unknown).toHaveLength(1);
    await indexAll(); // idempotent
    expect((await balances(ctx.db, s.accountId)).available).toBe(78_000_000n);
    expect((await checkInvariants(ctx.db)).ok).toBe(true);
  });

  it("rolls back a reorg: reverses orphaned deposits, books the spent part as loss and freezes the account", async () => {
    const { app, ctx, chain, indexAll } = await setup();
    const s = await signIn(app);
    chain.mine(3);
    chain.emit(C.vault, DEPOSITED, { accountRef: accountRef(s.accountId), token: C.usdc, from: OTHER, amount: 10_000_000n });
    chain.mine(3);
    await indexAll();
    expect((await balances(ctx.db, s.accountId)).available).toBe(10_000_000n);

    // the user spends $4 of it before the reorg lands
    await ctx.db.query("update ledger_accounts set balance_micro = balance_micro - 4000000 where owner = $1 and code = 'available'", [s.accountId]);
    await ctx.db.query("update ledger_accounts set balance_micro = balance_micro + 4000000 where owner = 'platform' and code = 'external'");
    chain.reorg(5); // deeper than the 2 confirmations
    chain.mine(3);
    await indexAll();

    const dep = await ctx.db.one<{ status: string }>("select status from deposits");
    expect(dep!.status).toBe("orphaned");
    expect((await balances(ctx.db, s.accountId)).available).toBe(0n);
    const loss = await ctx.db.one<{ b: bigint }>("select balance_micro b from ledger_accounts where owner = 'platform' and code = 'reorg_loss'");
    expect(loss!.b).toBe(-4_000_000n);
    expect((await getAccount(ctx.db, s.accountId))!.frozen).toBe(true);
  });

  it("records stake changes with block time (for TWAB rewards)", async () => {
    const { ctx, chain, indexAll } = await setup();
    chain.emit(C.staking, STAKED, { account: OTHER, amount: 5n * 10n ** 21n, total: 5n * 10n ** 21n });
    chain.mine(3);
    await indexAll();
    const r = await ctx.db.one<{ address: string; delta: string; block_time: bigint }>("select address, delta, block_time from stake_events");
    expect(r).toMatchObject({ address: OTHER.toLowerCase(), delta: "5000000000000000000000" });
    expect(r!.block_time).toBeGreaterThan(1_700_000_000n);
  });
});

describe("withdrawals", () => {
  it("API books it, signer signs a voucher the contract accepts, indexer completes it", async () => {
    const { app, ctx, chain, indexAll } = await setup();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "20");
    const r = await app.inject({ method: "POST", url: "/api/withdrawals", headers: { cookie: s.cookie }, payload: { amount_usd: "12.5", chain_id: 31337, token: "USDC" } });
    expect(r.statusCode).toBe(200);
    expect((await balances(ctx.db, s.accountId))).toMatchObject({ available: 7_500_000n, withdrawing: 12_500_000n });

    const writes: unknown[] = [];
    const writer: ChainWriter = { write: async (_c, req) => { writes.push(req); return "0xfeed"; } };
    const handlers = signerHandlers({ db: ctx.db, cfg: ctx.cfg, key: SIGNER, writer, log: silentLogger });
    expect(await runOnce({ db: ctx.db, handlers })).toBe(1);

    const list = (await app.inject({ method: "GET", url: "/api/withdrawals", headers: { cookie: s.cookie } })).json();
    const v = list.data[0].voucher;
    expect(v.tx.to).toBe(C.gateway);
    const w = { account: v.message.account, token: v.message.token, amount: BigInt(v.message.amount), nonce: BigInt(v.message.nonce), deadline: BigInt(v.message.deadline) };
    expect(w.amount).toBe(12_500_000n);
    expect(await recoverWithdrawalSigner(31337, C.gateway, w, v.signature)).toBe(SIGNER.address);

    chain.emit(C.gateway, WITHDRAWN, { account: w.account, token: w.token, amount: w.amount, nonce: w.nonce });
    chain.mine(3);
    await indexAll();
    expect((await balances(ctx.db, s.accountId))).toMatchObject({ available: 7_500_000n, withdrawing: 0n });
    expect((await ctx.db.one<{ status: string }>("select status from withdrawals"))!.status).toBe("executed");
    expect((await checkInvariants(ctx.db)).ok).toBe(true);
  });

  it("only pays out to a linked wallet, and returns expired vouchers to the balance", async () => {
    const { app, ctx } = await setup();
    const s = await signIn(app);
    await fund(ctx, s.accountId, "5");
    const bad = await app.inject({ method: "POST", url: "/api/withdrawals", headers: { cookie: s.cookie }, payload: { amount_usd: "2", chain_id: 31337, token: "USDC", to: OTHER } });
    expect(bad.statusCode).toBe(403);
    await app.inject({ method: "POST", url: "/api/withdrawals", headers: { cookie: s.cookie }, payload: { amount_usd: "2", chain_id: 31337, token: "USDC" } });
    await ctx.db.query("update withdrawals set deadline = extract(epoch from now())::bigint - 7200");
    const handlers = signerHandlers({ db: ctx.db, cfg: ctx.cfg, key: SIGNER, writer: { write: async () => "0x" }, log: silentLogger });
    await handlers["withdrawal.expire"]({ id: 0n, queue: "withdrawal.expire", payload: {}, attempts: 1, max_attempts: 5 });
    expect((await balances(ctx.db, s.accountId))).toMatchObject({ available: 5_000_000n, withdrawing: 0n });
  });
});
