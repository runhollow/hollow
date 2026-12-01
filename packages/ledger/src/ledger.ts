// Double-entry ledger. Every money movement is one txn whose legs sum to zero; balances are materialized on
// ledger_accounts in the same transaction. Callers pass a transaction handle (Q) from db.tx().
import { big, type Q } from "@hollow/db";
import { ApiError } from "@hollow/shared";

export const PLATFORM = "platform";
/** Platform accounts that may go negative: they represent the outside world or platform expense. */
const NEGATIVE_OK = new Set(["external", "promo", "rewards_pool", "overage", "reorg_loss", "trial_cost"]);

export type Leg = { owner: string; code: string; amount: bigint };
export type TxnKind =
  | "deposit" | "deposit_reversal" | "hold" | "settle" | "release" | "promo" | "reward"
  | "withdraw_request" | "withdraw_complete" | "withdraw_expire" | "adjust";

export class InsufficientFunds extends ApiError {
  constructor(msg = "Balance too low for this call's hold. Top up and try again.") {
    super("insufficient_balance", msg);
  }
}

async function lockAccount(q: Q, owner: string, code: string) {
  const r = await q.one<{ id: bigint; balance_micro: bigint; allow_negative: boolean }>(
    `insert into ledger_accounts (owner, code, allow_negative) values ($1, $2, $3)
     on conflict (owner, code) do update set owner = excluded.owner
     returning id, balance_micro, allow_negative`,
    [owner, code, owner === PLATFORM && NEGATIVE_OK.has(code)],
  );
  return r!;
}

/**
 * Post a balanced transaction. Idempotent on `idem`: a repeat returns { duplicate: true } and moves nothing.
 * Legs on the same account are merged; accounts are locked in a fixed order to avoid deadlocks.
 */
export async function post(q: Q, p: { kind: TxnKind; idem: string; legs: Leg[]; meta?: Record<string, unknown> }) {
  const merged = new Map<string, Leg>();
  for (const l of p.legs) {
    if (l.amount === 0n) continue;
    const k = `${l.owner}|${l.code}`;
    const m = merged.get(k);
    merged.set(k, m ? { ...m, amount: m.amount + l.amount } : { ...l });
  }
  const legs = [...merged.values()].filter((l) => l.amount !== 0n).sort((a, b) => (a.owner + a.code < b.owner + b.code ? -1 : 1));
  const sum = legs.reduce((s, l) => s + l.amount, 0n);
  if (sum !== 0n) throw new Error(`Unbalanced ledger txn ${p.kind}: ${sum}`);

  const t = await q.one<{ id: bigint }>(
    "insert into ledger_txns (kind, idempotency_key, meta) values ($1, $2, $3) on conflict (idempotency_key) do nothing returning id",
    [p.kind, p.idem, JSON.stringify(p.meta ?? {}, (_k, v) => (typeof v === "bigint" ? v.toString() : v))],
  );
  if (!t) return { duplicate: true as const, txnId: null };

  for (const l of legs) {
    const acct = await lockAccount(q, l.owner, l.code);
    const next = big(acct.balance_micro) + l.amount;
    if (next < 0n && !acct.allow_negative) throw new InsufficientFunds();
    await q.query("update ledger_accounts set balance_micro = $1 where id = $2", [next, acct.id]);
    await q.query("insert into ledger_entries (txn_id, ledger_account_id, amount_micro) values ($1, $2, $3)", [t.id, acct.id, l.amount]);
  }
  return { duplicate: false as const, txnId: t.id };
}

export async function balanceOf(q: Q, owner: string, code: string): Promise<bigint> {
  const r = await q.one<{ b: bigint }>("select balance_micro b from ledger_accounts where owner = $1 and code = $2", [owner, code]);
  return big(r?.b);
}

export async function balances(q: Q, accountId: string) {
  const rows = await q.query<{ code: string; b: bigint }>("select code, balance_micro b from ledger_accounts where owner = $1", [accountId]);
  const get = (c: string) => big(rows.find((r) => r.code === c)?.b);
  return { available: get("available"), held: get("held"), withdrawing: get("withdrawals_pending") };
}

// ---------- named movements ----------
export const creditDeposit = (q: Q, accountId: string, amount: bigint, idem: string, meta?: Record<string, unknown>) =>
  post(q, { kind: "deposit", idem, meta, legs: [{ owner: PLATFORM, code: "external", amount: -amount }, { owner: accountId, code: "available", amount }] });

export const creditPromo = (q: Q, accountId: string, amount: bigint, idem: string, meta?: Record<string, unknown>) =>
  post(q, { kind: "promo", idem, meta, legs: [{ owner: PLATFORM, code: "promo", amount: -amount }, { owner: accountId, code: "available", amount }] });

export const creditReward = (q: Q, accountId: string, amount: bigint, idem: string, meta?: Record<string, unknown>) =>
  post(q, { kind: "reward", idem, meta, legs: [{ owner: PLATFORM, code: "rewards_pool", amount: -amount }, { owner: accountId, code: "available", amount }] });

/** Reverse a deposit lost to a reorg. Takes what is still available; the rest is booked as platform loss and the account is frozen. */
export async function reverseDeposit(q: Q, accountId: string, amount: bigint, idem: string) {
  const avail = await balanceOf(q, accountId, "available");
  const take = avail < amount ? avail : amount;
  const loss = amount - take;
  const r = await post(q, {
    kind: "deposit_reversal", idem, meta: { amount, loss },
    legs: [
      { owner: accountId, code: "available", amount: -take },
      { owner: PLATFORM, code: "external", amount },
      { owner: PLATFORM, code: "reorg_loss", amount: -loss },
    ],
  });
  if (!r.duplicate && loss > 0n) await q.query("update accounts set frozen = true where id = $1", [accountId]);
  return { ...r, loss };
}

export const requestWithdrawal = (q: Q, accountId: string, amount: bigint, idem: string) =>
  post(q, { kind: "withdraw_request", idem, legs: [{ owner: accountId, code: "available", amount: -amount }, { owner: accountId, code: "withdrawals_pending", amount }] });
export const completeWithdrawal = (q: Q, accountId: string, amount: bigint, idem: string) =>
  post(q, { kind: "withdraw_complete", idem, legs: [{ owner: accountId, code: "withdrawals_pending", amount: -amount }, { owner: PLATFORM, code: "external", amount }] });
export const expireWithdrawal = (q: Q, accountId: string, amount: bigint, idem: string) =>
  post(q, { kind: "withdraw_expire", idem, legs: [{ owner: accountId, code: "withdrawals_pending", amount: -amount }, { owner: accountId, code: "available", amount }] });

/** Ledger health: every txn sums to zero, and every materialized balance equals the sum of its entries. */
export async function checkInvariants(q: Q) {
  const unbalanced = await q.query("select txn_id from ledger_entries group by txn_id having sum(amount_micro) <> 0");
  const total = await q.one<{ s: string | null }>("select sum(amount_micro)::text s from ledger_entries");
  const drift = await q.query(
    `select a.id from ledger_accounts a left join (select ledger_account_id, sum(amount_micro) s from ledger_entries group by 1) e
     on e.ledger_account_id = a.id where a.balance_micro <> coalesce(e.s, 0)`,
  );
  const negative = await q.query("select id from ledger_accounts where balance_micro < 0 and not allow_negative");
  return { ok: !unbalanced.length && BigInt(total?.s ?? 0) === 0n && !drift.length && !negative.length, unbalanced: unbalanced.length, drift: drift.length, negative: negative.length };
}

export async function history(q: Q, accountId: string, limit = 50, beforeId?: bigint) {
  return q.query<{ id: bigint; kind: string; code: string; amount_micro: bigint; created_at: Date; meta: unknown }>(
    `select e.id, t.kind, a.code, e.amount_micro, t.created_at, t.meta
     from ledger_entries e join ledger_accounts a on a.id = e.ledger_account_id join ledger_txns t on t.id = e.txn_id
     where a.owner = $1 and ($2::bigint is null or e.id < $2) order by e.id desc limit $3`,
    [accountId, beforeId ?? null, limit],
  );
}
