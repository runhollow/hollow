/**
 * Deploys the full Hollow contract suite to a LOCAL Hardhat network and writes
 * deployments/<chainId>.json.
 *
 *   npm run deploy:local                 # in-process simulated network (ephemeral)
 *   npx hardhat node                     # in another terminal, then:
 *   npm run deploy:localhost             # persistent localhost:8545 node
 */
import { network } from "hardhat";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, isAddress, parseEther, parseUnits } from "viem";

const here = dirname(fileURLToPath(import.meta.url));

const conn = await network.create();
const { viem, networkName } = conn;
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();

// Safety: this script must only ever target a local development chain.
if (chainId !== 31337 && chainId !== 1337) {
  throw new Error(`deploy-local refuses to run on chainId ${chainId} (network "${networkName}")`);
}

const [deployer] = await viem.getWalletClients();
const me = deployer.account.address;

const HOUR = 3600n;
const DAY = 24n * HOUR;
const usdc = (n: string) => parseUnits(n, 6);
const units = (n: string) => parseUnits(n, 18);

console.log(`Deploying Hollow contracts to "${networkName}" (chainId ${chainId}) from ${me}`);

const mockStable = await viem.deployContract("MockStable", ["USD Coin (Mock)", "USDC"]);
const hollowToken = await viem.deployContract("HollowToken", ["Hollow", "HOLLOW", units("1000000000"), me]);

const depositVault = await viem.deployContract("DepositVault", [me, HOUR]);
await publicClient.waitForTransactionReceipt({ hash: await depositVault.write.setTokenAllowed([mockStable.address, true]) });

const withdrawalGateway = await viem.deployContract("WithdrawalGateway", [me, me]);
const limits = { globalDaily: usdc("100000"), accountDaily: usdc("10000") };
await publicClient.waitForTransactionReceipt({
  hash: await withdrawalGateway.write.setLimits([mockStable.address, limits.globalDaily, limits.accountDaily]),
});

const stakingTiers = await viem.deployContract("StakingTiers", [me, hollowToken.address, 7n * DAY]);
const tiers = { thresholds: [units("10000"), units("100000"), units("1000000")], discountBps: [500, 1000, 2000] };
await publicClient.waitForTransactionReceipt({
  hash: await stakingTiers.write.setTiers([tiers.thresholds, tiers.discountBps]),
});

const rewardsDistributor = await viem.deployContract("RewardsDistributor", [me, me, HOUR]);
const receiptAnchor = await viem.deployContract("ReceiptAnchor", [me, me]);
const providerRegistry = await viem.deployContract("ProviderRegistry", [me, parseEther("0.1"), 7n * DAY]);

// Local convenience: give the deployer test USDC and seed the gateway with liquidity.
await publicClient.waitForTransactionReceipt({ hash: await mockStable.write.mint([me, usdc("1000000")]) });
await publicClient.waitForTransactionReceipt({
  hash: await mockStable.write.mint([withdrawalGateway.address, usdc("1000000")]),
});

const block = await publicClient.getBlock();
const out = {
  chainId,
  network: networkName,
  deployer: me,
  blockNumber: Number(block.number),
  timestamp: Number(block.timestamp),
  contracts: {
    MockStable: mockStable.address,
    HollowToken: hollowToken.address,
    DepositVault: depositVault.address,
    WithdrawalGateway: withdrawalGateway.address,
    StakingTiers: stakingTiers.address,
    RewardsDistributor: rewardsDistributor.address,
    ReceiptAnchor: receiptAnchor.address,
    ProviderRegistry: providerRegistry.address,
  },
  config: {
    mockStable: { name: "USD Coin (Mock)", symbol: "USDC", decimals: 6 },
    hollowToken: { name: "Hollow", symbol: "HOLLOW", supply: units("1000000000").toString() },
    depositVault: { sweepDelaySeconds: Number(HOUR), allowedTokens: [mockStable.address] },
    withdrawalGateway: {
      signer: me,
      eip712: { name: "Static Withdrawals", version: "1" },
      limits: {
        [mockStable.address]: {
          globalDaily: limits.globalDaily.toString(),
          accountDaily: limits.accountDaily.toString(),
        },
      },
    },
    stakingTiers: {
      cooldownSeconds: Number(7n * DAY),
      thresholds: tiers.thresholds.map(String),
      discountBps: tiers.discountBps,
    },
    rewardsDistributor: { signer: me, challengeWindowSeconds: Number(HOUR) },
    receiptAnchor: { signer: me },
    providerRegistry: { minStakeWei: parseEther("0.1").toString(), exitDelaySeconds: Number(7n * DAY) },
  },
};

const file = resolve(here, "..", "deployments", `${chainId}.json`);
mkdirSync(dirname(file), { recursive: true });
// Checksum every address (values and object keys) for consumers.
const checksum = (v: unknown): unknown =>
  typeof v === "string" && isAddress(v, { strict: false })
    ? getAddress(v)
    : Array.isArray(v)
      ? v.map(checksum)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.entries(v).map(([k, x]) => [isAddress(k, { strict: false }) ? getAddress(k) : k, checksum(x)]),
          )
        : v;
const final = checksum(out) as typeof out;
writeFileSync(file, JSON.stringify(final, null, 2) + "\n");
console.table(final.contracts);
console.log(`Wrote ${file}`);
