// Chain indexer. Per chain: read confirmed blocks in chunks, decode the events we care about, apply them to the
// DB in one transaction per chunk, and checkpoint block hashes so a reorg (even one deeper than the confirmation
// depth) is detected and rolled back: orphaned deposits are reversed in the ledger.
import { decodeEventLog, padHex, type Hex } from "viem";
import type { Db, Q } from "@hollow/db";
import {
  depositAddressFromXpub, depositVaultAbi, receiptAnchorAbi, rewardsDistributorAbi, stakingTiersAbi, TRANSFER_EVENT,
  uuidFromRef, withdrawalGatewayAbi, type ChainReader, type RawLog,
} from "@hollow/chain";
import { completeWithdrawal, creditDeposit, creditReward, reverseDeposit, upsertAccountByWallet } from "@hollow/ledger";
import { M, unitsToMicro, type ChainConfig, type Config, type Logger } from "@hollow/shared";
import { emitEvent } from "@hollow/app-api";

const ALL_EVENTS = [TRANSFER_EVENT, ...depositVaultAbi, ...withdrawalGatewayAbi, ...stakingTiersAbi, ...rewardsDistributorAbi, ...receiptAnchorAbi].filter((x) => x.type === "event");
const STREAM = "main";
const KEEP_CHECKPOINTS = 512;

export type IndexerDeps = {
  db: Db;
  cfg: Config;
  chain: ChainConfig;
  reader: ChainReader;
  log: Logger;
  /** micro-USD per whole native token, or null when unknown (deposits then wait for review). */
  tokenPrice?: () => Promise<bigint | null>;
};

type Decoded = { name: string; args: Record<string, unknown>; log: RawLog };
const lower = (a: string) => a.toLowerCase();

function decode(l: RawLog): Decoded | null {
  try {
    const d = decodeEventLog({ abi: ALL_EVENTS, data: l.data, topics: l.topics as [Hex, ...Hex[]], strict: true });
    return { name: d.eventName, args: d.args as Record<string, unknown>, log: l };
  } catch {
    return null;
  }
}

/** HD deposit addresses (lowercase) -> account id. */
async function hdAddresses(d: IndexerDeps) {
  const map = new Map<string, string>();
  if (!d.cfg.DEPOSIT_XPUB) return map;
  const rows = await d.db.query<{ id: string; hd_index: bigint }>("select id, hd_index from accounts where hd_index is not null");
  for (const r of rows) map.set(lower(depositAddressFromXpub(d.cfg.DEPOSIT_XPUB, r.hd_index)), r.id);
  return map;
}

/** One pass: handle a reorg if there is one, then index up to one chunk of newly confirmed blocks. */
export async function indexOnce(d: IndexerDeps): Promise<{ from: bigint; to: bigint; events: number; reorgTo?: bigint } | null> {
  const { db, chain, reader } = d;
  const cur = await db.one<{ block_number: bigint; block_hash: string }>("select block_number, block_hash from indexer_cursors where chain_id = $1 and stream = $2", [chain.id, STREAM]);
  let reorgTo: bigint | undefined;
  if (cur && (await reader.blockHash(cur.block_number)) !== cur.block_hash) reorgTo = await rollback(d);

  const after = reorgTo ?? cur?.block_number ?? BigInt((chain.startBlock ?? 1) - 1);
  const head = await reader.head();
  const safe = head - BigInt(chain.confirmations);
  const from = after + 1n;
  if (from > safe) return reorgTo != null ? { from, to: after, events: 0, reorgTo } : null;
  const to = safe < from + BigInt(chain.chunk) - 1n ? safe : from + BigInt(chain.chunk) - 1n;

  const hd = await hdAddresses(d);
  const c = chain.contracts;
  const vault = c.vault ? lower(c.vault) : null;
  const tokens = [...chain.stables.map((s) => s.address), ...(chain.token ? [chain.token.address] : [])];
  const recipients = [...hd.keys(), ...(vault ? [vault] : [])];

  const [transfers, contractLogs] = await Promise.all([
    recipients.length && tokens.length
      ? reader.logs({ address: tokens as Hex[], topics: [TRANSFER_EVENT_TOPIC, null, recipients.map((a) => padHex(a as Hex, { size: 32 }))], fromBlock: from, toBlock: to })
      : Promise.resolve([]),
    reader.logs({ address: [c.vault, c.gateway, c.staking, c.rewards, c.anchor].filter(Boolean) as Hex[], fromBlock: from, toBlock: to }),
  ]);
  const events = [...transfers, ...contractLogs]
    .sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1))
    .map(decode)
    .filter((x): x is Decoded => !!x);

  const vaultDepositTxs = new Set(events.filter((e) => e.name === "Deposited").map((e) => lower(e.log.txHash)));
  const price = chain.token ? await (d.tokenPrice?.() ?? Promise.resolve(null)) : null;
  const times = new Map<bigint, bigint>();
  const timeOf = async (n: bigint) => times.get(n) ?? (times.set(n, await reader.blockTime(n)), times.get(n)!);
  for (const e of events) if (e.name === "Staked" || e.name === "UnstakeRequested") await timeOf(e.log.blockNumber);
  const toHash = (await reader.blockHash(to))!;

  await db.tx(async (q) => {
    for (const e of events) await apply(q, d, e, { hd, vault, vaultDepositTxs, price, times });
    await q.query(
      `insert into indexer_cursors (chain_id, stream, block_number, block_hash) values ($1,$2,$3,$4)
       on conflict (chain_id, stream) do update set block_number = excluded.block_number, block_hash = excluded.block_hash`,
      [chain.id, STREAM, to, toHash],
    );
    await q.query("insert into indexer_checkpoints (chain_id, block_number, block_hash) values ($1,$2,$3) on conflict do nothing", [chain.id, to, toHash]);
    await q.query(
      "delete from indexer_checkpoints where chain_id = $1 and block_number < (select min(block_number) from (select block_number from indexer_checkpoints where chain_id = $1 order by block_number desc limit $2) k)",
      [chain.id, KEEP_CHECKPOINTS],
    );
  });
  return { from, to, events: events.length, reorgTo };
}

const TRANSFER_EVENT_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" as Hex;

type ApplyCtx = { hd: Map<string, string>; vault: string | null; vaultDepositTxs: Set<string>; price: bigint | null; times: Map<bigint, bigint> };

async function apply(q: Q, d: IndexerDeps, e: Decoded, a: ApplyCtx) {
  const { chain } = d;
  const l = e.log;
  switch (e.name) {
    case "Deposited": {
      const acct = uuidFromRef(e.args.accountRef as Hex);
      const exists = acct ? await q.one("select id from accounts where id = $1", [acct]) : null;
      await incoming(q, d, l, e.args.token as Hex, e.args.amount as bigint, "vault", exists ? acct : null, lower(e.args.from as string), a.price);
      return;
    }
    case "Transfer": {
      const to = lower(e.args.to as string);
      if (to === a.vault) {
        // a deposit() moves tokens with its own Transfer; anything else sent straight to the vault has no account
        if (!a.vaultDepositTxs.has(lower(l.txHash))) await unknownInflow(q, chain.id, l, to, null, e.args.value as bigint);
        return;
      }
      const acct = a.hd.get(to);
      if (acct) await incoming(q, d, { ...l, address: l.address }, l.address, e.args.value as bigint, "hd", acct, lower(e.args.from as string), a.price);
      return;
    }
    case "Staked":
    case "UnstakeRequested": {
      const delta = (e.args.amount as bigint) * (e.name === "Staked" ? 1n : -1n);
      await q.query(
        "insert into stake_events (chain_id, tx_hash, log_index, block_number, block_time, address, delta) values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing",
        [chain.id, l.txHash, l.logIndex, l.blockNumber, a.times.get(l.blockNumber)!, lower(e.args.account as string), delta.toString()],
      );
      return;
    }
    case "Withdrawn": {
      const w = await q.one<{ id: string; account_id: string; amount_micro: bigint; status: string }>(
        "select id, account_id, amount_micro, status from withdrawals where chain_id = $1 and nonce = $2 for update", [chain.id, (e.args.nonce as bigint).toString()]);
      if (!w) { d.log.warn("withdrawal event with unknown nonce", { chain: chain.id, tx: l.txHash }); return; }
      if (w.status === "executed") return;
      if (w.status === "expired") d.log.error("expired voucher was executed on-chain", { id: w.id, tx: l.txHash }); // cannot happen: deadline is enforced on-chain and expiry waits past it
      await q.query("update withdrawals set status = 'executed', tx_hash = $2 where id = $1", [w.id, l.txHash]);
      if (w.status !== "expired") await completeWithdrawal(q, w.account_id, w.amount_micro, `wd-done:${w.id}`);
      await emitEvent(q, w.account_id, "withdrawal.executed", { withdrawal_id: w.id, tx_hash: l.txHash });
      return;
    }
    case "Anchored":
      await q.query("update epochs set status = 'anchored', anchor_tx = $2 where id = $1", [(e.args.epoch as bigint).toString(), l.txHash]);
      return;
    case "RootPosted":
      await q.query("update epochs set rewards_tx = $2 where id = $1", [(e.args.epoch as bigint).toString(), l.txHash]);
      return;
    case "CreditClaimed": {
      // claimed on-chain (proof checked by the contract, once per epoch per address): credit the balance
      const acct = await upsertAccountByWallet(q, e.args.account as string);
      await creditReward(q, acct.id, e.args.amount as bigint, `reward:${chain.id}:${e.args.epoch}:${lower(e.args.account as string)}`, { epoch: String(e.args.epoch), tx: l.txHash });
      return;
    }
  }
}

async function incoming(q: Q, d: IndexerDeps, l: RawLog, token: Hex, raw: bigint, path: "vault" | "hd", accountId: string | null, from: string, price: bigint | null) {
  const { chain, cfg } = d;
  const stable = chain.stables.find((s) => lower(s.address) === lower(token));
  const native = chain.token && lower(chain.token.address) === lower(token) ? chain.token : null;
  if ((!stable && !native) || !accountId) return unknownInflow(q, chain.id, l, path === "vault" ? lower(chain.contracts.vault!) : "hd", accountId, raw, token);

  let usd = 0n;
  let status: "credited" | "review" = "credited";
  if (stable) usd = unitsToMicro(raw, stable.decimals);
  else {
    usd = price ? unitsToMicro(raw, native!.decimals, price) : 0n;
    // unknown price, or a large token deposit: a human looks first (thin pools are easy to push around)
    if (!price || usd > BigInt(Math.round(cfg.TOKEN_REVIEW_USD * 1e6))) status = "review";
  }
  const ins = await q.one<{ id: bigint }>(
    `insert into deposits (chain_id, tx_hash, log_index, block_number, block_hash, token, symbol, amount_raw, usd_micro, path, account_id, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict (chain_id, tx_hash, log_index) do nothing returning id`,
    [chain.id, l.txHash, l.logIndex, l.blockNumber, l.blockHash, lower(token), stable?.symbol ?? native!.symbol, raw.toString(), usd, path, accountId, status],
  );
  if (!ins) return;
  M.deposits.inc({ chain: String(chain.id), status });
  if (status === "credited") {
    await creditDeposit(q, accountId, usd, `dep:${chain.id}:${l.txHash}:${l.logIndex}`, { depositId: ins.id.toString(), from });
    await emitEvent(q, accountId, "deposit.credited", { deposit_id: ins.id.toString(), chain_id: chain.id, tx_hash: l.txHash, usd_micro: usd.toString() });
  }
}

async function unknownInflow(q: Q, chainId: number, l: RawLog, to: string, accountId: string | null, raw: bigint, token: string = l.address) {
  await q.query(
    `insert into unknown_inflows (chain_id, tx_hash, log_index, block_number, token, to_address, account_id, amount_raw) values ($1,$2,$3,$4,$5,$6,$7,$8)
     on conflict do nothing`,
    [chainId, l.txHash, l.logIndex, l.blockNumber, lower(token), to, accountId, raw.toString()],
  );
}

/** Find the newest checkpoint still on the canonical chain and undo everything indexed above it. */
async function rollback(d: IndexerDeps): Promise<bigint> {
  const { db, chain, reader } = d;
  const cps = await db.query<{ block_number: bigint; block_hash: string }>("select block_number, block_hash from indexer_checkpoints where chain_id = $1 order by block_number desc", [chain.id]);
  let fork = BigInt((chain.startBlock ?? 1) - 1);
  for (const cp of cps) if ((await reader.blockHash(cp.block_number)) === cp.block_hash) { fork = cp.block_number; break; }
  const forkHash = (await reader.blockHash(fork)) ?? "0x";
  d.log.warn("reorg detected, rolling back", { chain: chain.id, to: fork.toString() });
  M.reorgs.inc({ chain: String(chain.id) });

  await db.tx(async (q) => {
    const orphans = await q.query<{ id: bigint; account_id: string | null; usd_micro: bigint; status: string }>(
      "select id, account_id, usd_micro, status from deposits where chain_id = $1 and block_number > $2 and path <> 'x402' and status in ('credited','review') for update",
      [chain.id, fork],
    );
    for (const o of orphans) {
      if (o.status === "credited" && o.account_id) await reverseDeposit(q, o.account_id, o.usd_micro, `dep-rev:${o.id}`);
      await q.query("update deposits set status = 'orphaned' where id = $1", [o.id]);
    }
    // stake history and unresolved inflows above the fork are simply re-read from the new chain
    await q.query("delete from stake_events where chain_id = $1 and block_number > $2", [chain.id, fork]);
    await q.query("delete from unknown_inflows where chain_id = $1 and block_number > $2 and not resolved", [chain.id, fork]);
    await q.query("delete from indexer_checkpoints where chain_id = $1 and block_number > $2", [chain.id, fork]);
    await q.query("update indexer_cursors set block_number = $3, block_hash = $4 where chain_id = $1 and stream = $2", [chain.id, STREAM, fork, forkHash]);
  });
  return fork;
}

export async function runIndexer(d: IndexerDeps, signal?: AbortSignal, idleMs = 4000) {
  while (!signal?.aborted) {
    const r = await indexOnce(d).catch((e) => { d.log.error("index pass failed", { chain: d.chain.id, error: (e as Error).message }); return null; });
    if (r) d.log.info("indexed", { chain: d.chain.id, from: r.from.toString(), to: r.to.toString(), events: r.events });
    else await new Promise((res) => setTimeout(res, idleMs));
  }
}
