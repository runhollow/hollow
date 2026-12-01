// The signer is the ONLY process with keys. It has no HTTP surface: it takes jobs from the queue, signs
// withdrawal vouchers, posts receipt/reward roots, settles x402 authorizations and sweeps HD deposit addresses.
// Keys: a local private key (dev / small deployments) or a KMS-backed key (implement KmsKey for your cloud).
import { createWalletClient, encodeFunctionData, http, parseAbi, type Abi, type Hex } from "viem";
import { privateKeyToAccount, type LocalAccount } from "viem/accounts";
import type { Db } from "@hollow/db";
import { depositPrivateKey, eip3009Abi, receiptAnchorAbi, rewardsDistributorAbi, signWithdrawal, viemChain, type PaymentPayload } from "@hollow/chain";
import { expireWithdrawal, reverseDeposit } from "@hollow/ledger";
import type { Handler } from "@hollow/queue";
import type { Config, Logger } from "@hollow/shared";
import { emitEvent } from "@hollow/app-api";

/** A signing key. LocalAccount satisfies it; a KMS key must too (sign digests remotely, never export). */
export type SigningKey = Pick<LocalAccount, "address" | "signTypedData" | "signMessage">;

/**
 * KMS-backed key: implement with your provider's asymmetric secp256k1 key (AWS KMS ECC_SECG_P256K1, GCP
 * EC_SIGN_SECP256K1_SHA256, ...): sign the 32-byte digest, normalize s to the low half, recover v.
 * Not wired in this repo because it needs cloud credentials to test.
 */
export class KmsKey implements SigningKey {
  constructor(readonly address: Hex, private keyId: string) {}
  signTypedData(): Promise<Hex> { throw new Error(`KMS signing not configured (key ${this.keyId})`); }
  signMessage(): Promise<Hex> { throw new Error(`KMS signing not configured (key ${this.keyId})`); }
}

export type WriteReq = { address: Hex; abi: Abi; functionName: string; args: readonly unknown[] };
/** Sends transactions. Tests use a fake that records calls. */
export interface ChainWriter {
  write(chainId: number, req: WriteReq, from?: Hex /* private key; default: the signer key */): Promise<Hex>;
  read?(chainId: number, req: WriteReq): Promise<unknown>;
}

export function viemWriter(cfg: Config, key: LocalAccount): ChainWriter {
  return {
    async write(chainId, req, from) {
      const c = cfg.chains.find((x) => x.id === chainId);
      if (!c?.rpcs.length) throw Object.assign(new Error(`chain ${chainId} has no RPC`), { retryable: false });
      const account = from ? privateKeyToAccount(from) : key;
      const wallet = createWalletClient({ account, chain: viemChain(c), transport: http(c.rpcs[0]) });
      return wallet.sendTransaction({ to: req.address, data: encodeFunctionData({ abi: req.abi, functionName: req.functionName, args: req.args } as never) } as never);
    },
  };
}

export class NonRetryable extends Error { retryable = false; }
const ERC20 = parseAbi(["function transfer(address to, uint256 amount) returns (bool)", "function balanceOf(address) view returns (uint256)"]);

export type SignerDeps = { db: Db; cfg: Config; key: SigningKey; writer: ChainWriter; log: Logger; mnemonic?: string; treasury?: Hex };

export function signerHandlers(d: SignerDeps): Record<string, Handler> {
  const { db, cfg, key, writer, log } = d;
  const chainOf = (id: number) => {
    const c = cfg.chains.find((x) => x.id === id);
    if (!c) throw new NonRetryable(`unknown chain ${id}`);
    return c;
  };

  return {
    "withdrawal.sign": async (job) => {
      const w = await db.one<{ id: string; to_address: Hex; chain_id: number; token: Hex; amount_raw: string; nonce: string; deadline: bigint; status: string }>(
        "select * from withdrawals where id = $1", [job.payload.id]);
      if (!w || w.status !== "signing") return;
      const gateway = chainOf(w.chain_id).contracts.gateway as Hex | undefined;
      if (!gateway) throw new NonRetryable(`chain ${w.chain_id} has no withdrawal gateway`);
      const signature = await signWithdrawal(key as never, w.chain_id, gateway, { account: w.to_address, token: w.token, amount: BigInt(w.amount_raw), nonce: BigInt(w.nonce), deadline: BigInt(w.deadline) });
      await db.tx(async (q) => {
        const upd = await q.query<{ account_id: string }>("update withdrawals set signature = $2, status = 'ready' where id = $1 and status = 'signing' returning account_id", [w.id, signature]);
        if (upd.length) await emitEvent(q, upd[0].account_id, "withdrawal.ready", { withdrawal_id: w.id });
      });
      log.info("voucher signed", { id: w.id });
    },

    "epoch.anchor": async (job) => {
      const e = await db.one<{ id: bigint; receipts_root: Hex; receipts_count: number; anchor_tx: string | null }>("select id, receipts_root, receipts_count, anchor_tx from epochs where id = $1", [job.payload.epoch]);
      if (!e?.receipts_root || e.anchor_tx) return;
      for (const c of cfg.chains.filter((x) => x.contracts.anchor)) {
        const tx = await writer.write(c.id, { address: c.contracts.anchor as Hex, abi: receiptAnchorAbi, functionName: "anchor", args: [e.id, e.receipts_root, BigInt(e.receipts_count)] });
        await db.query("update epochs set anchor_tx = $2 where id = $1", [e.id, tx]);
        log.info("receipts root anchored", { epoch: e.id.toString(), chain: c.id, tx });
        return; // one anchor chain is enough; the root is the same everywhere
      }
    },

    "rewards.post": async (job) => {
      const e = await db.one<{ id: bigint; rewards_root: Hex | null; rewards_total_micro: bigint | null; rewards_tx: string | null }>("select id, rewards_root, rewards_total_micro, rewards_tx from epochs where id = $1", [job.payload.epoch]);
      if (!e?.rewards_root || e.rewards_tx || !e.rewards_total_micro) return;
      const c = cfg.chains.find((x) => x.contracts.rewards);
      if (!c) return;
      const tx = await writer.write(c.id, { address: c.contracts.rewards as Hex, abi: rewardsDistributorAbi, functionName: "postRoot", args: [e.id, e.rewards_root, e.rewards_total_micro] });
      await db.query("update epochs set rewards_tx = $2 where id = $1", [e.id, tx]);
    },

    "x402.settle": async (job) => {
      const p = job.payload as { depositId: string; accountId: string; chainId: number; payment: PaymentPayload };
      const dep = await db.one<{ status: string; usd_micro: bigint }>("select status, usd_micro from deposits where id = $1", [p.depositId]);
      if (!dep || dep.status !== "credited") return;
      const a = p.payment.payload.authorization;
      try {
        const tx = await writer.write(p.chainId, {
          address: cfg.X402_ASSET as Hex, abi: eip3009Abi, functionName: "transferWithAuthorization",
          args: [a.from, a.to, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, p.payment.payload.signature],
        });
        await db.query("update deposits set block_hash = $2 where id = $1", [p.depositId, tx]);
      } catch (e) {
        const msg = (e as Error).message;
        const permanent = /revert|invalid signature|authorization is used|expired/i.test(msg);
        if (!permanent && job.attempts < job.max_attempts) throw e; // RPC trouble: retry later
        // the payment will never land: take the credit back (what is left of it) and freeze if it was spent
        await db.tx(async (q) => {
          await reverseDeposit(q, p.accountId, dep.usd_micro, `x402-rev:${p.depositId}`);
          await q.query("update deposits set status = 'rejected' where id = $1", [p.depositId]);
        });
        log.error("x402 settlement failed, credit reversed", { depositId: p.depositId, error: msg });
      }
    },

    "hd.sweep": async (job) => {
      if (!d.mnemonic || !d.treasury) throw new NonRetryable("hd.sweep needs DEPOSIT_MNEMONIC and TREASURY_ADDRESS");
      const p = job.payload as { chainId: number; hdIndex: string; token: Hex; amount: string };
      const pk = depositPrivateKey(d.mnemonic, BigInt(p.hdIndex));
      // the address needs a little native gas first; operators fund it (or use a paymaster) before sweeping
      await writer.write(p.chainId, { address: p.token, abi: ERC20, functionName: "transfer", args: [d.treasury, BigInt(p.amount)] }, pk);
    },

    "withdrawal.expire": async () => {
      // past the deadline (plus a safety margin for indexer lag) and never executed: the money goes back
      const rows = await db.query<{ id: string; account_id: string; amount_micro: bigint; chain_id: number; nonce: string }>(
        "select id, account_id, amount_micro, chain_id, nonce from withdrawals where status in ('signing','ready') and deadline < extract(epoch from now())::bigint - 3600");
      for (const w of rows) {
        const c = cfg.chains.find((x) => x.id === w.chain_id);
        if (writer.read && c?.contracts.gateway) {
          const used = await writer.read(w.chain_id, { address: c.contracts.gateway as Hex, abi: parseAbi(["function usedNonce(uint256) view returns (bool)"]), functionName: "usedNonce", args: [BigInt(w.nonce)] });
          if (used) continue; // executed; the indexer will record it
        }
        await db.tx(async (q) => {
          const upd = await q.query("update withdrawals set status = 'expired' where id = $1 and status in ('signing','ready') returning id", [w.id]);
          if (upd.length) await expireWithdrawal(q, w.account_id, w.amount_micro, `wd-expire:${w.id}`);
        });
      }
    },
  };
}

