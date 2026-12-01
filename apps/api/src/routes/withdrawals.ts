// Withdrawals: the API books the request (available -> withdrawals_pending) and queues a voucher for the signer.
// The user submits the signed voucher to WithdrawalGateway themselves (or any relayer does); the indexer sees
// Withdrawn and completes it. Vouchers that expire unused are returned to the balance by the signer.
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { encodeFunctionData, getAddress, type Hex } from "viem";
import { randomNonce, withdrawalDomain, withdrawalGatewayAbi, WITHDRAWAL_TYPES } from "@hollow/chain";
import { getAccount, requestWithdrawal } from "@hollow/ledger";
import { enqueue } from "@hollow/queue";
import { microToUnits, usdToMicro } from "@hollow/shared";
import type { Ctx } from "../context";
import { route, USD } from "../http";
import { ApiError, money } from "../util";

const MIN_MICRO = 1_000_000n;
const TTL_SECONDS = 24 * 3600;

export function withdrawalRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, {
    method: "POST", url: "/api/withdrawals", summary: "Withdraw stablecoins to one of your linked wallets", tags: ["billing"], auth: "session", perm: "billing:withdraw",
    body: z.object({ amount_usd: USD, chain_id: z.number().int(), token: z.string(), to: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional() }),
  }, async ({ req, p, body }) => {
    const chain = ctx.cfg.chains.find((c) => c.id === body.chain_id && c.contracts.gateway);
    if (!chain) throw new ApiError("invalid_request", `Withdrawals are not available on chain ${body.chain_id}`);
    const token = chain.stables.find((s) => s.symbol.toLowerCase() === body.token.toLowerCase() || s.address.toLowerCase() === body.token.toLowerCase());
    if (!token) throw new ApiError("invalid_request", `Withdrawals pay out in ${chain.stables.map((s) => s.symbol).join(", ") || "no token"} on this chain`);
    const amount = usdToMicro(body.amount_usd);
    if (amount < MIN_MICRO) throw new ApiError("invalid_request", "The minimum withdrawal is $1");
    const acct = await getAccount(ctx.db, p!.accountId);
    if (acct?.frozen) throw new ApiError("forbidden", "This account is frozen. Contact support.");

    // only to a wallet the signed-in person has proven they control
    const wallets = await ctx.db.query<{ address: string }>("select address from account_wallets where account_id = $1", [p!.actorId]);
    const to = (body.to ?? (p!.kind === "session" ? p!.address : null) ?? wallets[0]?.address)?.toLowerCase();
    if (!to || !wallets.some((w) => w.address === to)) throw new ApiError("forbidden", "You can only withdraw to a wallet linked to your account");

    const idem = (req.headers["idempotency-key"] as string | undefined)?.slice(0, 100);
    const id = randomUUID();
    const nonce = randomNonce();
    const deadline = BigInt(Math.floor(Date.now() / 1000) + TTL_SECONDS);
    const r = await ctx.db.tx(async (q) => {
      const booked = await requestWithdrawal(q, p!.accountId, amount, idem ? `wd:${p!.accountId}:${idem}` : `wd:${id}`);
      if (booked.duplicate) return null;
      await q.query(
        `insert into withdrawals (id, account_id, to_address, chain_id, token, amount_micro, amount_raw, nonce, deadline, status)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'signing')`,
        [id, p!.accountId, to, chain.id, token.address.toLowerCase(), amount, microToUnits(amount, token.decimals).toString(), nonce.toString(), deadline],
      );
      await enqueue(q, "withdrawal.sign", { id }, { dedupeKey: `wd-sign:${id}` });
      return id;
    });
    if (!r) throw new ApiError("conflict", "This Idempotency-Key was already used for a withdrawal");
    return { id: r, status: "signing", amount: money(amount), to: getAddress(to), chain_id: chain.id, token: token.symbol, expires_at: new Date(Number(deadline) * 1000).toISOString() };
  });

  route(app, ctx, { method: "GET", url: "/api/withdrawals", summary: "Your withdrawals; ready ones include the signed voucher and ready-to-send calldata", tags: ["billing"], auth: "session", perm: "billing:read" }, async ({ p }) => {
    const rows = await ctx.db.query<{ id: string; to_address: Hex; chain_id: number; token: Hex; amount_micro: bigint; amount_raw: string; nonce: string; deadline: bigint; signature: Hex | null; status: string; tx_hash: string | null; created_at: Date }>(
      "select * from withdrawals where account_id = $1 order by created_at desc limit 100", [p!.accountId]);
    return {
      data: rows.map((w) => {
        const gateway = ctx.cfg.chains.find((c) => c.id === w.chain_id)?.contracts.gateway as Hex | undefined;
        const message = { account: getAddress(w.to_address), token: getAddress(w.token), amount: w.amount_raw, nonce: w.nonce, deadline: w.deadline.toString() };
        return {
          id: w.id, status: w.status, amount: money(w.amount_micro), chain_id: w.chain_id, to: message.account, tx_hash: w.tx_hash, created_at: w.created_at,
          voucher: w.status === "ready" && w.signature && gateway ? {
            domain: withdrawalDomain(w.chain_id, gateway), types: WITHDRAWAL_TYPES, message, signature: w.signature,
            tx: { to: gateway, data: encodeFunctionData({ abi: withdrawalGatewayAbi, functionName: "withdraw", args: [{ account: message.account, token: message.token, amount: BigInt(w.amount_raw), nonce: BigInt(w.nonce), deadline: w.deadline }, w.signature] }) },
          } : null,
        };
      }),
    };
  });
}
