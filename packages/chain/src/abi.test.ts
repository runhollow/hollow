// The backend's hand-written ABIs must match the compiled contracts (regenerate with `npm run export-abis` in /contracts).
import { describe, expect, it } from "vitest";
import { formatAbiItem } from "viem/utils";
import type { AbiEvent } from "viem";
import { hollowAbis } from "./abi/generated";
import { depositVaultAbi, receiptAnchorAbi, rewardsDistributorAbi, stakingTiersAbi, withdrawalGatewayAbi } from "./abis";

const full = (x: { type: string }) => (x.type === "event" ? `${formatAbiItem(x as AbiEvent)}|${(x as AbiEvent).inputs.map((i) => (i.indexed ? 1 : 0)).join("")}` : formatAbiItem(x as never));

describe("ABIs match the compiled contracts", () => {
  const pairs = [
    ["DepositVault", depositVaultAbi], ["WithdrawalGateway", withdrawalGatewayAbi], ["StakingTiers", stakingTiersAbi],
    ["RewardsDistributor", rewardsDistributorAbi], ["ReceiptAnchor", receiptAnchorAbi],
  ] as const;
  for (const [name, mine] of pairs)
    it(name, () => {
      const compiled = new Set((hollowAbis[name] as readonly { type: string }[]).filter((x) => x.type === "function" || x.type === "event").map(full));
      for (const item of (mine as readonly { type: string }[]).filter((x) => x.type === "function" || x.type === "event")) expect(compiled, full(item)).toContain(full(item));
    });
});
