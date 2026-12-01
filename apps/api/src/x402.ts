// x402: a client with no account pays per request with a signed EIP-3009 authorization in X-PAYMENT.
// We verify it off-chain, credit the payer's wallet account (created on first use), serve the call from that
// balance, and queue the on-chain transferWithAuthorization for the signer. Unused credit stays on the account
// (the payer can sign in with the same wallet later and see or withdraw it).
import type { FastifyReply, FastifyRequest } from "fastify";
import { getAddress, type Hex } from "viem";
import { decodePayment, requirements, verifyPayment, type PaymentRequirements } from "@hollow/chain";
import { creditDeposit, upsertAccountByWallet } from "@hollow/ledger";
import { enqueue } from "@hollow/queue";
import { ApiError, maxBig, microToUnits, unitsToMicro, usdToMicro } from "@hollow/shared";
import type { Ctx } from "./context";

export function x402Requirements(ctx: Ctx, req: FastifyRequest, minMicro: bigint): PaymentRequirements {
  const c = ctx.cfg;
  const amount = microToUnits(maxBig(minMicro, usdToMicro(c.X402_MIN_USD)), c.X402_ASSET_DECIMALS);
  return requirements({
    chainId: c.X402_CHAIN_ID, asset: c.X402_ASSET as Hex, payTo: c.X402_PAY_TO as Hex, amount,
    resource: `${req.protocol}://${req.host}${req.url.split("?")[0]}`, name: c.X402_ASSET_NAME, version: c.X402_ASSET_VERSION,
  });
}

/** 402 in the x402 wire format: { x402Version, error, accepts: [requirements] }. */
export const paymentRequired = (ctx: Ctx, req: FastifyRequest, minMicro: bigint, why = "Payment required. Send X-PAYMENT, an API key, or sign in.") =>
  new ApiError("payment_required", why, { x402Version: 1, accepts: [x402Requirements(ctx, req, minMicro)] });

export async function payWithX402(ctx: Ctx, req: FastifyRequest, reply: FastifyReply, header: string, minMicro: bigint): Promise<string> {
  const c = ctx.cfg;
  if (!c.X402_ENABLED || !c.X402_ASSET || !c.X402_PAY_TO) throw new ApiError("invalid_request", "x402 payments are not enabled here");
  const reqs = x402Requirements(ctx, req, minMicro);
  let payload;
  try { payload = decodePayment(header); } catch { throw paymentRequired(ctx, req, minMicro, "X-PAYMENT is malformed"); }
  const v = await verifyPayment(payload, reqs, c.X402_CHAIN_ID);
  if (!v.ok) throw paymentRequired(ctx, req, minMicro, `Payment rejected: ${v.reason}`);
  const a = payload.payload.authorization;
  const credit = unitsToMicro(v.value, c.X402_ASSET_DECIMALS);

  const accountId = await ctx.db.tx(async (q) => {
    const fresh = await q.query("insert into x402_nonces (chain_id, asset, payer, nonce) values ($1,$2,$3,$4) on conflict do nothing returning nonce",
      [c.X402_CHAIN_ID, getAddress(c.X402_ASSET).toLowerCase(), v.payer.toLowerCase(), a.nonce.toLowerCase()]);
    if (!fresh.length) throw paymentRequired(ctx, req, minMicro, "This payment authorization was already used");
    const acct = await upsertAccountByWallet(q, v.payer, "eoa");
    const dep = await q.one<{ id: bigint }>(
      `insert into deposits (chain_id, tx_hash, log_index, block_number, block_hash, token, symbol, amount_raw, usd_micro, path, account_id, status)
       values ($1, $2, 0, 0, '0x', $3, 'x402', $4, $5, 'x402', $6, 'credited') returning id`,
      [c.X402_CHAIN_ID, a.nonce.toLowerCase(), c.X402_ASSET.toLowerCase(), v.value.toString(), credit, acct.id],
    );
    await creditDeposit(q, acct.id, credit, `x402:${c.X402_CHAIN_ID}:${a.nonce.toLowerCase()}`, { payer: v.payer, depositId: dep!.id.toString() });
    // the signer submits transferWithAuthorization; if it fails on-chain, it reverses this credit
    await enqueue(q, "x402.settle", { depositId: dep!.id.toString(), accountId: acct.id, chainId: c.X402_CHAIN_ID, payment: payload }, { dedupeKey: `x402:${a.nonce.toLowerCase()}`, maxAttempts: 8 });
    return acct.id;
  });
  reply.header("x-payment-response", Buffer.from(JSON.stringify({ success: true, payer: v.payer, network: reqs.network, credited_micro: credit.toString() })).toString("base64"));
  return accountId;
}
