// Per-call billing: hold the worst case, then settle to real usage. The key's spend cap counts OPEN HOLDS
// (reserved_micro), checked under a row lock, so parallel requests can never push a key past its cap.
import { randomUUID } from "node:crypto";
import { big, type Db, type Q } from "@hollow/db";
import { ApiError, hmac, M, minBig } from "@hollow/shared";
import { callIdHash, receiptLeaf, type ReceiptFields } from "@hollow/chain";
import { InsufficientFunds, PLATFORM, post } from "./ledger";

export type CallSource = "api" | "app" | "trial" | "x402";
export type Hold = { callId: string; accountId: string | null; keyId: string | null; held: bigint; modelId: string; priceVersion: number };

export async function holdCall(
  db: Db,
  p: { accountId: string | null; keyId?: string | null; modelId: string; priceVersion: number; kind: string; source: CallSource; amount: bigint; discountBps?: number },
): Promise<Hold> {
  const callId = randomUUID();
  return db.tx(async (q) => {
    if (p.keyId) {
      const k = await q.one<{ cap_micro: bigint | null; spent_micro: bigint; reserved_micro: bigint }>(
        "select cap_micro, spent_micro, reserved_micro from api_keys where id = $1 for update",
        [p.keyId],
      );
      if (!k) throw new ApiError("invalid_key", "Invalid API key");
      if (k.cap_micro != null && big(k.spent_micro) + big(k.reserved_micro) + p.amount > big(k.cap_micro))
        throw new ApiError("key_cap_reached", "This key has reached its spend cap (open holds count toward the cap).");
      await q.query("update api_keys set reserved_micro = reserved_micro + $1, last_used_at = now() where id = $2", [p.amount, p.keyId]);
    }
    if (p.accountId) {
      const a = await q.one<{ frozen: boolean }>("select frozen from accounts where id = $1", [p.accountId]);
      if (!a) throw new ApiError("unauthenticated", "Unknown account");
      if (a.frozen) throw new ApiError("forbidden", "This account is frozen. Contact support.");
      await post(q, {
        kind: "hold", idem: `hold:${callId}`, meta: { callId, model: p.modelId },
        legs: [{ owner: p.accountId, code: "available", amount: -p.amount }, { owner: p.accountId, code: "held", amount: p.amount }],
      });
    }
    await q.query(
      `insert into calls (id, account_id, key_id, model_id, price_version, kind, source, held_micro, discount_bps, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'held')`,
      [callId, p.accountId, p.keyId ?? null, p.modelId, p.priceVersion, p.kind, p.source, p.amount, p.discountBps ?? 0],
    );
    return { callId, accountId: p.accountId, keyId: p.keyId ?? null, held: p.amount, modelId: p.modelId, priceVersion: p.priceVersion };
  });
}

export type Usage = { cost: bigint; listCost?: bigint | null; tokIn?: bigint; tokOut?: bigint; units?: bigint; provider?: string; failed?: boolean };
export type Settlement = { callId: string; charged: bigint; held: bigint; overage: bigint; status: "settled" | "failed"; receipt: ReceiptFields | null; duplicate: boolean };

export type BillingCtx = { epochSeconds: number; accountHashSecret: string; now?: () => number };
export const epochOf = (ms: number, epochSeconds: number) => BigInt(Math.floor(ms / 1000 / epochSeconds));
export const accountHash = (secret: string, accountId: string) => `0x${hmac(secret, `acct:${accountId}`)}` as `0x${string}`;

/**
 * Settle a hold. Idempotent: settling twice returns the first result. If real usage exceeds the hold, the extra is
 * taken from the available balance; whatever still can't be covered is booked to platform:overage (and metered).
 */
export async function settleCall(db: Db, h: Hold, u: Usage, ctx: BillingCtx): Promise<Settlement> {
  return db.tx((q) => settleIn(q, h, u, ctx));
}

export async function settleIn(q: Q, h: Hold, u: Usage, ctx: BillingCtx): Promise<Settlement> {
  const call = await q.one<{ status: string; cost_micro: bigint; held_micro: bigint; source: string }>(
    "select status, cost_micro, held_micro, source from calls where id = $1 for update",
    [h.callId],
  );
  if (!call) throw new Error(`No call ${h.callId}`);
  if (call.status !== "held")
    return { callId: h.callId, charged: big(call.cost_micro), held: big(call.held_micro), overage: 0n, status: call.status === "settled" ? "settled" : "failed", receipt: null, duplicate: true };

  const held = big(call.held_micro);
  const cost = u.failed ? 0n : u.cost < 0n ? 0n : u.cost;
  const fromHold = minBig(cost, held);
  let extra = cost - fromHold;
  let fromAvail = 0n, overage = 0n;

  if (h.accountId) {
    if (extra > 0n) {
      const avail = big((await q.one<{ b: bigint }>("select balance_micro b from ledger_accounts where owner = $1 and code = 'available' for update", [h.accountId]))?.b);
      fromAvail = minBig(extra, avail + (held - fromHold));
      overage = extra - fromAvail;
    }
    await post(q, {
      kind: u.failed ? "release" : "settle", idem: `settle:${h.callId}`, meta: { callId: h.callId, cost, overage },
      legs: [
        { owner: h.accountId, code: "held", amount: -held },
        { owner: h.accountId, code: "available", amount: held - fromHold - fromAvail },
        { owner: PLATFORM, code: "revenue", amount: fromHold + fromAvail + overage },
        { owner: PLATFORM, code: "overage", amount: -overage },
      ],
    });
  } else {
    // trial (no account): nothing moves in the ledger, the cost is only recorded on the call row
    extra = 0n;
  }
  const charged = h.accountId ? fromHold + fromAvail : cost;
  if (h.keyId) await q.query("update api_keys set reserved_micro = reserved_micro - $1, spent_micro = spent_micro + $2 where id = $3", [held, charged, h.keyId]);

  const now = ctx.now?.() ?? Date.now();
  const epoch = epochOf(now, ctx.epochSeconds);
  const status = u.failed ? "failed" : "settled";
  await q.query(
    `update calls set status = $1, cost_micro = $2, list_cost_micro = $3, tok_in = $4, tok_out = $5, units = $6, provider = $7,
     epoch = $8, settled_at = now() where id = $9`,
    [status, charged, u.listCost ?? null, u.tokIn ?? 0n, u.tokOut ?? 0n, u.units ?? 0n, u.provider ?? null, epoch, h.callId],
  );

  let receipt: ReceiptFields | null = null;
  if (status === "settled" && h.accountId) {
    receipt = {
      callId: callIdHash(h.callId), accountHash: accountHash(ctx.accountHashSecret, h.accountId), model: h.modelId,
      priceVersion: h.priceVersion, tokIn: String(u.tokIn ?? 0n), tokOut: String(u.tokOut ?? 0n), units: String(u.units ?? 0n),
      costMicro: String(charged), epoch: String(epoch),
    };
    await q.query("insert into receipts (call_id, epoch, leaf, fields) values ($1,$2,$3,$4) on conflict do nothing", [h.callId, epoch, receiptLeaf(receipt), JSON.stringify(receipt)]);
  }
  M.calls.inc({ model: h.modelId, outcome: status });
  if (charged > 0n) M.revenueMicro.inc({ model: h.modelId }, Number(charged));
  if (overage > 0n) M.overageMicro.inc({ model: h.modelId }, Number(overage));
  return { callId: h.callId, charged, held, overage, status, receipt, duplicate: false };
}

/** Release holds left open longer than the longest allowed request (crashed process, lost stream). */
export async function releaseStaleHolds(db: Db, olderThanSeconds: number, ctx: BillingCtx) {
  const rows = await db.query<{ id: string; account_id: string | null; key_id: string | null; held_micro: bigint; model_id: string; price_version: number }>(
    "select id, account_id, key_id, held_micro, model_id, price_version from calls where status = 'held' and created_at < now() - ($1 || ' seconds')::interval",
    [String(olderThanSeconds)],
  );
  for (const r of rows)
    await settleCall(db, { callId: r.id, accountId: r.account_id, keyId: r.key_id, held: big(r.held_micro), modelId: r.model_id, priceVersion: r.price_version }, { cost: 0n, failed: true }, ctx);
  return rows.length;
}

export { InsufficientFunds };
