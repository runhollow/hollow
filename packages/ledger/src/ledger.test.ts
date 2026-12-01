import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { memoryDb, type Db } from "@hollow/db";
import {
  balances, checkInvariants, creditDeposit, expireWithdrawal, completeWithdrawal, holdCall, releaseStaleHolds, requestWithdrawal,
  reverseDeposit, settleCall, upsertAccountByWallet, balanceOf, PLATFORM,
} from "./index";

const ctx = { epochSeconds: 3600, accountHashSecret: "test-secret-0123456789" };

async function setup(usd = 10) {
  const db = await memoryDb();
  const acct = await db.tx((q) => upsertAccountByWallet(q, "0x" + "ab".repeat(20)));
  if (usd) await db.tx((q) => creditDeposit(q, acct.id, BigInt(usd * 1e6), `dep:${randomUUID()}`));
  return { db, acct };
}
async function key(db: Db, accountId: string, capUsd: number | null) {
  const id = randomUUID();
  await db.query("insert into api_keys (id, account_id, created_by, name, prefix, key_hash, cap_micro) values ($1,$2,$2,'k','p',$3,$4)", [id, accountId, randomUUID(), capUsd == null ? null : BigInt(capUsd * 1e6)]);
  return id;
}

describe("ledger", () => {
  it("is idempotent on the idempotency key", async () => {
    const { db, acct } = await setup(0);
    await db.tx((q) => creditDeposit(q, acct.id, 5_000_000n, "dep:x"));
    const again = await db.tx((q) => creditDeposit(q, acct.id, 5_000_000n, "dep:x"));
    expect(again.duplicate).toBe(true);
    expect((await balances(db, acct.id)).available).toBe(5_000_000n);
    expect((await checkInvariants(db)).ok).toBe(true);
  });

  it("hold then settle charges usage and releases the rest", async () => {
    const { db, acct } = await setup(10);
    const h = await holdCall(db, { accountId: acct.id, modelId: "m", priceVersion: 1, kind: "chat", source: "app", amount: 2_000_000n });
    expect(await balances(db, acct.id)).toMatchObject({ available: 8_000_000n, held: 2_000_000n });
    const s = await settleCall(db, h, { cost: 300_000n, tokIn: 10n, tokOut: 20n }, ctx);
    expect(s).toMatchObject({ charged: 300_000n, overage: 0n, status: "settled" });
    expect(s.receipt?.costMicro).toBe("300000");
    expect(await balances(db, acct.id)).toMatchObject({ available: 9_700_000n, held: 0n });
    expect(await balanceOf(db, PLATFORM, "revenue")).toBe(300_000n);
    const dup = await settleCall(db, h, { cost: 999n }, ctx);
    expect(dup.duplicate).toBe(true);
    expect((await checkInvariants(db)).ok).toBe(true);
  });

  it("a failed call costs nothing", async () => {
    const { db, acct } = await setup(1);
    const h = await holdCall(db, { accountId: acct.id, modelId: "m", priceVersion: 1, kind: "chat", source: "app", amount: 500_000n });
    await settleCall(db, h, { cost: 400_000n, failed: true }, ctx);
    expect((await balances(db, acct.id)).available).toBe(1_000_000n);
  });

  it("usage above the hold is charged from the balance, then booked as overage", async () => {
    const { db, acct } = await setup(1);
    const h = await holdCall(db, { accountId: acct.id, modelId: "m", priceVersion: 1, kind: "chat", source: "app", amount: 400_000n });
    const s = await settleCall(db, h, { cost: 1_500_000n }, ctx);
    expect(s.charged).toBe(1_000_000n);
    expect(s.overage).toBe(500_000n);
    expect((await balances(db, acct.id)).available).toBe(0n);
    expect(await balanceOf(db, PLATFORM, "overage")).toBe(-500_000n);
    expect((await checkInvariants(db)).ok).toBe(true);
  });

  it("rejects a hold larger than the balance", async () => {
    const { db, acct } = await setup(1);
    await expect(holdCall(db, { accountId: acct.id, modelId: "m", priceVersion: 1, kind: "chat", source: "app", amount: 1_000_001n })).rejects.toMatchObject({ code: "insufficient_balance" });
    expect(await db.query("select * from calls")).toHaveLength(0);
  });

  it("200 parallel holds never exceed a $1 key cap (open holds count)", async () => {
    const { db, acct } = await setup(100);
    const k = await key(db, acct.id, 1);
    const results = await Promise.allSettled(
      Array.from({ length: 200 }, () => holdCall(db, { accountId: acct.id, keyId: k, modelId: "m", priceVersion: 1, kind: "chat", source: "api", amount: 30_000n })),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBe(33); // floor(1_000_000 / 30_000)
    for (const r of results) if (r.status === "rejected") expect((r.reason as { code: string }).code).toBe("key_cap_reached");
    const row = await db.one<{ reserved_micro: bigint }>("select reserved_micro from api_keys where id = $1", [k]);
    expect(row!.reserved_micro).toBe(990_000n);
  });

  it("spent + reserved is enforced after settles too", async () => {
    const { db, acct } = await setup(100);
    const k = await key(db, acct.id, 1);
    const h = await holdCall(db, { accountId: acct.id, keyId: k, modelId: "m", priceVersion: 1, kind: "chat", source: "api", amount: 900_000n });
    await settleCall(db, h, { cost: 800_000n }, ctx);
    await expect(holdCall(db, { accountId: acct.id, keyId: k, modelId: "m", priceVersion: 1, kind: "chat", source: "api", amount: 300_000n })).rejects.toMatchObject({ code: "key_cap_reached" });
    await holdCall(db, { accountId: acct.id, keyId: k, modelId: "m", priceVersion: 1, kind: "chat", source: "api", amount: 200_000n });
  });

  it("random operations keep every invariant (property test)", async () => {
    const { db, acct } = await setup(0);
    let seed = 7;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
    const open: Awaited<ReturnType<typeof holdCall>>[] = [];
    for (let i = 0; i < 150; i++) {
      const op = rnd(5);
      try {
        if (op === 0) await db.tx((q) => creditDeposit(q, acct.id, BigInt(rnd(3_000_000)), `d${i}`));
        else if (op === 1) open.push(await holdCall(db, { accountId: acct.id, modelId: "m", priceVersion: 1, kind: "chat", source: "app", amount: BigInt(rnd(1_000_000) + 1) }));
        else if (op === 2 && open.length) await settleCall(db, open.splice(rnd(open.length), 1)[0], { cost: BigInt(rnd(2_000_000)) }, ctx);
        else if (op === 3 && open.length) await settleCall(db, open.splice(rnd(open.length), 1)[0], { cost: 0n, failed: true }, ctx);
        else if (op === 4) await db.tx((q) => reverseDeposit(q, acct.id, BigInt(rnd(500_000)), `r${i}`));
      } catch (e) {
        expect((e as { code?: string }).code).toBe("insufficient_balance");
      }
    }
    const inv = await checkInvariants(db);
    expect(inv).toMatchObject({ ok: true });
  });

  it("releases stale holds", async () => {
    const { db, acct } = await setup(5);
    await holdCall(db, { accountId: acct.id, modelId: "m", priceVersion: 1, kind: "chat", source: "app", amount: 1_000_000n });
    await db.query("update calls set created_at = now() - interval '2 hours'");
    expect(await releaseStaleHolds(db, 600, ctx)).toBe(1);
    expect(await balances(db, acct.id)).toMatchObject({ available: 5_000_000n, held: 0n });
  });

  it("withdrawal request, expiry and completion move money correctly", async () => {
    const { db, acct } = await setup(10);
    await db.tx((q) => requestWithdrawal(q, acct.id, 4_000_000n, "w1"));
    expect(await balances(db, acct.id)).toMatchObject({ available: 6_000_000n, withdrawing: 4_000_000n });
    await db.tx((q) => expireWithdrawal(q, acct.id, 4_000_000n, "w1:x"));
    expect((await balances(db, acct.id)).available).toBe(10_000_000n);
    await db.tx((q) => requestWithdrawal(q, acct.id, 3_000_000n, "w2"));
    await db.tx((q) => completeWithdrawal(q, acct.id, 3_000_000n, "w2:done"));
    expect(await balances(db, acct.id)).toMatchObject({ available: 7_000_000n, withdrawing: 0n });
    expect((await checkInvariants(db)).ok).toBe(true);
  });

  it("a reorg reversal after the money was spent freezes the account and books the loss", async () => {
    const { db, acct } = await setup(0);
    await db.tx((q) => creditDeposit(q, acct.id, 2_000_000n, "dep:reorg"));
    const h = await holdCall(db, { accountId: acct.id, modelId: "m", priceVersion: 1, kind: "chat", source: "app", amount: 1_500_000n });
    await settleCall(db, h, { cost: 1_500_000n }, ctx);
    const r = await db.tx((q) => reverseDeposit(q, acct.id, 2_000_000n, "rev:reorg"));
    expect(r.loss).toBe(1_500_000n);
    expect((await db.one<{ frozen: boolean }>("select frozen from accounts where id = $1", [acct.id]))!.frozen).toBe(true);
    expect((await checkInvariants(db)).ok).toBe(true);
  });
});
