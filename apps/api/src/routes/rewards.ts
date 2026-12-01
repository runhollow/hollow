// Verifiability: every settled call is a leaf in its epoch's receipts tree, whose root is anchored on-chain.
// Anyone holding a receipt can check it against the anchored root without trusting us (see the SDK).
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { encodeFunctionData, getAddress, type Hex } from "viem";
import { proofFromDump, receiptTuple, rewardsDistributorAbi, type ReceiptFields } from "@hollow/chain";
import type { Ctx } from "../context";
import { route } from "../http";
import { ApiError, money } from "../util";

export function rewardsRoutes(app: FastifyInstance, ctx: Ctx) {
  route(app, ctx, {
    method: "GET", url: "/api/epochs", summary: "Closed epochs: receipts root and count, anchor transaction, rewards root and total (public)", tags: ["verify"], auth: "none",
    query: z.object({ limit: z.coerce.number().int().min(1).max(100).default(30) }),
  }, async ({ query }) => {
    const rows = await ctx.db.query<{ id: bigint; starts_at: Date; ends_at: Date; receipts_root: string; receipts_count: number; anchor_tx: string | null; rewards_root: string | null; rewards_total_micro: bigint | null; rewards_tx: string | null; status: string }>(
      "select id, starts_at, ends_at, receipts_root, receipts_count, anchor_tx, rewards_root, rewards_total_micro, rewards_tx, status from epochs order by id desc limit $1", [query.limit]);
    const anchor = ctx.cfg.chains.find((c) => c.contracts.anchor);
    return {
      anchor_contract: anchor ? { chain_id: anchor.id, address: anchor.contracts.anchor } : null,
      data: rows.map((e) => ({ ...e, id: e.id.toString(), rewards_total: e.rewards_total_micro == null ? null : money(e.rewards_total_micro), rewards_total_micro: undefined })),
    };
  });

  route(app, ctx, { method: "GET", url: "/api/receipts/:callId", summary: "A call's receipt, its leaf and (once its epoch is built) the Merkle proof to the anchored root", tags: ["verify"], auth: "any", perm: "usage:read" }, async ({ p, params }) => {
    const r = await ctx.db.one<{ fields: ReceiptFields; leaf: Hex; epoch: bigint; account_id: string }>(
      "select r.fields, r.leaf, r.epoch, c.account_id from receipts r join calls c on c.id = r.call_id where r.call_id = $1", [params.callId]);
    if (!r || r.account_id !== p!.accountId) throw new ApiError("not_found", "No receipt for that call on this account");
    const e = await ctx.db.one<{ receipts_tree: unknown; receipts_root: Hex; anchor_tx: string | null; status: string }>("select receipts_tree, receipts_root, anchor_tx, status from epochs where id = $1", [r.epoch]);
    const want = JSON.stringify(receiptTuple(r.fields).map(String));
    const proof = e?.receipts_tree ? proofFromDump(e.receipts_tree, (v) => JSON.stringify(v.map(String)) === want) : null;
    return {
      call_id: params.callId, epoch: r.epoch.toString(), fields: r.fields, leaf: r.leaf,
      proof: proof?.proof ?? null, root: proof?.root ?? null, epoch_status: e?.status ?? "open", anchor_tx: e?.anchor_tx ?? null,
    };
  });

  route(app, ctx, { method: "GET", url: "/api/rewards", summary: "Staking rewards for your wallets: amounts, proofs and ready-to-send claim calldata", tags: ["rewards"], auth: "session", perm: "billing:read" }, async ({ p }) => {
    const wallets = (await ctx.db.query<{ address: string }>("select address from account_wallets where account_id = $1", [p!.actorId])).map((w) => w.address);
    const epochs = await ctx.db.query<{ id: bigint; rewards_tree: unknown; rewards_tx: string | null }>("select id, rewards_tree, rewards_tx from epochs where rewards_tree is not null order by id desc limit 90");
    const chain = ctx.cfg.chains.find((c) => c.contracts.rewards);
    const out = [];
    for (const e of epochs)
      for (const w of wallets) {
        const pr = proofFromDump(e.rewards_tree, (v) => String(v[1]).toLowerCase() === w);
        if (!pr) continue;
        const leaf = (e.rewards_tree as { values: { value: string[] }[] }).values.find((x) => x.value[1].toLowerCase() === w)!.value;
        const amount = BigInt(leaf[2]);
        const claimed = !!(await ctx.db.one("select 1 from ledger_txns where idempotency_key like $1", [`reward:%:${e.id}:${w}`]));
        out.push({
          epoch: e.id.toString(), address: getAddress(w), amount: money(amount), proof: pr.proof, root: pr.root, posted: !!e.rewards_tx, claimed,
          claim_tx: chain && !claimed ? { chain_id: chain.id, to: chain.contracts.rewards, data: encodeFunctionData({ abi: rewardsDistributorAbi, functionName: "claim", args: [e.id, getAddress(w), amount, pr.proof] }) } : null,
        });
      }
    return { data: out };
  });
}
