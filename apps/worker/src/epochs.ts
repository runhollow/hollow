// Closes finished epochs: builds the receipts Merkle tree (every settled call) and the rewards tree (stakers by
// time-weighted average stake), stores both, and queues the signer to anchor/post the roots on-chain.
import type { Hex } from "viem";
import type { Db } from "@hollow/db";
import { allocate, buildReceiptsTree, buildRewardsTree, twab, type ReceiptFields } from "@hollow/chain";
import { epochOf } from "@hollow/ledger";
import { enqueue } from "@hollow/queue";
import type { Config, Logger } from "@hollow/shared";

export async function buildEpochs(db: Db, cfg: Config, log: Logger, now = Date.now()) {
  const current = epochOf(now, cfg.EPOCH_SECONDS);
  // epochs that ended, have receipts, and were not built yet (oldest first)
  const pending = await db.query<{ epoch: bigint }>(
    `select distinct r.epoch from receipts r left join epochs e on e.id = r.epoch
     where r.epoch < $1 and (e.id is null or e.status = 'open') order by 1 limit 10`, [current]);
  const built: bigint[] = [];
  for (const { epoch } of pending) {
    // a call may still be settling into this epoch; wait out a short grace period after the epoch ends
    const end = (epoch + 1n) * BigInt(cfg.EPOCH_SECONDS);
    if (now / 1000 < Number(end) + 60) continue;
    const rows = await db.query<{ fields: ReceiptFields }>("select fields from receipts where epoch = $1 order by call_id", [epoch]);
    const receipts = buildReceiptsTree(rows.map((r) => r.fields));
    const rewards = await rewardsFor(db, cfg, epoch);
    await db.tx(async (q) => {
      await q.query(
        `insert into epochs (id, starts_at, ends_at, receipts_root, receipts_count, receipts_tree, rewards_root, rewards_total_micro, rewards_tree, status)
         values ($1, to_timestamp($2), to_timestamp($3), $4, $5, $6, $7, $8, $9, 'built')
         on conflict (id) do update set receipts_root = excluded.receipts_root, receipts_count = excluded.receipts_count, receipts_tree = excluded.receipts_tree,
           rewards_root = excluded.rewards_root, rewards_total_micro = excluded.rewards_total_micro, rewards_tree = excluded.rewards_tree, status = 'built'
         where epochs.status = 'open'`,
        [epoch, Number(epoch) * cfg.EPOCH_SECONDS, Number(end), receipts.root, receipts.count, JSON.stringify(receipts.dump),
          rewards?.root ?? null, rewards?.total ?? null, rewards ? JSON.stringify(rewards.dump) : null],
      );
      await enqueue(q, "epoch.anchor", { epoch: epoch.toString() }, { dedupeKey: `anchor:${epoch}` });
      if (rewards) await enqueue(q, "rewards.post", { epoch: epoch.toString() }, { dedupeKey: `rewards:${epoch}` });
    });
    log.info("epoch built", { epoch: epoch.toString(), receipts: receipts.count, root: receipts.root, rewards: rewards?.total.toString() ?? "0" });
    built.push(epoch);
  }
  return built;
}

/** Rewards: a fixed USD credit pool per epoch, split by TWAB stake; addresses below the minimum get nothing. */
export async function rewardsFor(db: Db, cfg: Config, epoch: bigint) {
  const pool = BigInt(Math.round(cfg.REWARDS_POOL_USD_PER_EPOCH * 1e6));
  if (pool <= 0n) return null;
  const decimals = cfg.chains.find((c) => c.token)?.token?.decimals ?? 18;
  const start = Number(epoch) * cfg.EPOCH_SECONDS, end = start + cfg.EPOCH_SECONDS;
  const ev = await db.query<{ address: string; block_time: bigint; delta: string }>("select address, block_time, delta from stake_events where block_time < $1", [end]);
  const by = new Map<string, { time: number; delta: bigint }[]>();
  for (const e of ev) (by.get(e.address) ?? by.set(e.address, []).get(e.address)!).push({ time: Number(e.block_time), delta: BigInt(e.delta) });
  const twabs = new Map([...by].map(([a, list]) => [a, twab(list, start, end)]));
  const min = BigInt(Math.round(cfg.REWARDS_MIN_STAKE_TOKENS)) * 10n ** BigInt(decimals);
  const allocs = allocate(twabs, pool, min, cfg.REWARDS_MAX_SHARE_BPS).map((a) => ({ address: a.address as Hex, amountMicro: a.amountMicro }));
  return allocs.length ? buildRewardsTree(epoch, allocs) : null;
}
