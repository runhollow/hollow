/**
 * Deploys the Hollow contract suite to Base mainnet (chain 8453) against the REAL Circle USDC, and writes
 * deployments/8453.json plus the env lines the API and the web app need.
 *
 * Rehearse first on an in-process fork of Base. Nothing is sent to Base and no real key is used:
 *
 *   npx hardhat run --network baseFork scripts/deploy-mainnet.ts
 *
 * The real deployment is run by the operator, with their own key held in Hardhat's encrypted keystore
 * (never in a file, a chat or an env var):
 *
 *   npx hardhat keystore set BASE_DEPLOYER_KEY       # prompts for the key, stores it encrypted
 *   npx hardhat keystore set BASE_RPC_URL            # optional; defaults to https://mainnet.base.org
 *   $env:HOLLOW_SIGNER = "0x…"                      # hot signer address for withdrawals, rewards, anchors
 *   $env:HOLLOW_CONFIRM_MAINNET = "yes"
 *   npx hardhat run --network base scripts/deploy-mainnet.ts
 *
 * The deployer stays admin of every contract. The token supply goes to HOLLOW_TREASURY (default: the deployer).
 * No USDC is minted or moved: fund the WithdrawalGateway yourself once you are ready to pay withdrawals.
 */
import { network } from "hardhat";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, isAddress, parseAbi, parseEther, parseUnits, type Hex } from "viem";

const here = dirname(fileURLToPath(import.meta.url));
const BASE = 8453;
const USDC: Hex = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"; // Circle USDC on Base mainnet

const conn = await network.create();
const { viem, networkName } = conn;
const pc = await viem.getPublicClient();
const chainId = await pc.getChainId();
const rehearsal = networkName === "baseFork";

if (chainId !== BASE) throw new Error(`deploy-mainnet only targets Base (8453); network "${networkName}" is chain ${chainId}`);
if (!rehearsal && process.env.HOLLOW_CONFIRM_MAINNET !== "yes") {
  throw new Error('Real Base mainnet deployment. Set HOLLOW_CONFIRM_MAINNET=yes to go ahead (rehearse with --network baseFork first).');
}

const [deployer] = await viem.getWalletClients();
const me = deployer.account.address;
const addrEnv = (k: string, fallback?: Hex): Hex => {
  const v = process.env[k];
  if (!v) { if (fallback) return fallback; throw new Error(`${k} is required (an address)`); }
  if (!isAddress(v)) throw new Error(`${k} is not an address`);
  return getAddress(v);
};
// the hot signer signs withdrawal vouchers, reward roots and epoch anchors; keep it apart from the admin key
const signer = rehearsal ? addrEnv("HOLLOW_SIGNER", me) : addrEnv("HOLLOW_SIGNER");
const treasury = addrEnv("HOLLOW_TREASURY", me);
if (!rehearsal && signer === me) console.warn("! HOLLOW_SIGNER is the deployer. A separate hot signer is safer.");

const HOUR = 3600n;
const DAY = 24n * HOUR;
const usdc = (n: string) => parseUnits(n, 6);
const units = (n: string) => parseUnits(n, 18);
const limits = { globalDaily: usdc(process.env.HOLLOW_WITHDRAW_GLOBAL_DAILY ?? "10000"), accountDaily: usdc(process.env.HOLLOW_WITHDRAW_ACCOUNT_DAILY ?? "1000") };

const decimals = await pc.readContract({ address: USDC, abi: parseAbi(["function decimals() view returns (uint8)"]), functionName: "decimals" });
if (decimals !== 6) throw new Error(`USDC at ${USDC} reports ${decimals} decimals, expected 6`);

const eth = await pc.getBalance({ address: me });
console.log(`${rehearsal ? "REHEARSAL on a fork of" : "DEPLOYING to"} Base (8453) from ${me} · balance ${Number(eth) / 1e18} ETH`);
console.log(`signer ${signer} · treasury ${treasury} · withdraw limits ${limits.globalDaily / 1_000_000n}/${limits.accountDaily / 1_000_000n} USDC a day`);

const wait = async (hash: Hex) => { const r = await pc.waitForTransactionReceipt({ hash }); if (r.status !== "success") throw new Error(`tx ${hash} reverted`); };

const hollowToken = await viem.deployContract("HollowToken", ["Hollow", "HOLLOW", units("1000000000"), treasury]);
const depositVault = await viem.deployContract("DepositVault", [me, HOUR]);
await wait(await depositVault.write.setTokenAllowed([USDC, true]));
const withdrawalGateway = await viem.deployContract("WithdrawalGateway", [me, signer]);
await wait(await withdrawalGateway.write.setLimits([USDC, limits.globalDaily, limits.accountDaily]));
const stakingTiers = await viem.deployContract("StakingTiers", [me, hollowToken.address, 7n * DAY]);
const tiers = { thresholds: [units("10000"), units("100000"), units("1000000")], discountBps: [500, 1000, 2000] };
await wait(await stakingTiers.write.setTiers([tiers.thresholds, tiers.discountBps]));
const rewardsDistributor = await viem.deployContract("RewardsDistributor", [me, signer, HOUR]);
const receiptAnchor = await viem.deployContract("ReceiptAnchor", [me, signer]);
const providerRegistry = await viem.deployContract("ProviderRegistry", [me, parseEther("0.1"), 7n * DAY]);

const block = await pc.getBlock();
const contracts = {
  USDC,
  HollowToken: hollowToken.address,
  DepositVault: depositVault.address,
  WithdrawalGateway: withdrawalGateway.address,
  StakingTiers: stakingTiers.address,
  RewardsDistributor: rewardsDistributor.address,
  ReceiptAnchor: receiptAnchor.address,
  ProviderRegistry: providerRegistry.address,
};
const out = {
  chainId, network: networkName, rehearsal, deployer: me, signer, treasury,
  blockNumber: Number(block.number), timestamp: Number(block.timestamp),
  contracts: Object.fromEntries(Object.entries(contracts).map(([k, v]) => [k, getAddress(v)])),
  config: {
    withdrawalGateway: { eip712: { name: "Static Withdrawals", version: "1" }, limits: { globalDaily: limits.globalDaily.toString(), accountDaily: limits.accountDaily.toString() } },
    stakingTiers: { cooldownSeconds: Number(7n * DAY), thresholds: tiers.thresholds.map(String), discountBps: tiers.discountBps },
  },
};

const rpc = rehearsal ? "https://mainnet.base.org" : "<your Base RPC URL>";
const chain = {
  id: BASE, name: "Base", rpcs: [rpc], explorer: "https://basescan.org", confirmations: 12, startBlock: Number(block.number),
  contracts: { vault: out.contracts.DepositVault, gateway: out.contracts.WithdrawalGateway, staking: out.contracts.StakingTiers, rewards: out.contracts.RewardsDistributor, anchor: out.contracts.ReceiptAnchor, registry: out.contracts.ProviderRegistry },
  stables: [{ symbol: "USDC", address: USDC, decimals: 6 }],
  token: { symbol: "HOLLOW", address: out.contracts.HollowToken, decimals: 18, priceSource: "none" },
};

const file = resolve(here, "..", "deployments", rehearsal ? `${chainId}-rehearsal.json` : `${chainId}.json`);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
console.table(out.contracts);
console.log(`Wrote ${file}\n`);
console.log("# API env (.env), plus SIGNER_PRIVATE_KEY for the signer above, set by you:");
console.log(`CHAINS_JSON='${JSON.stringify([chain])}'`);
console.log(`ALLOWED_CHAIN_IDS=${BASE}`);
console.log(`X402_ENABLED=true\nX402_CHAIN_ID=${BASE}\nX402_ASSET=${USDC}\nX402_PAY_TO=${treasury}`);
console.log("\n# Web env (apps/web/.env.production):");
const { confirmations: _c, startBlock: _s, ...web } = chain;
console.log(`NEXT_PUBLIC_CHAINS='${JSON.stringify([web])}'`);
