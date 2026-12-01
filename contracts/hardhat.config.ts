import { configVariable, defineConfig } from "hardhat/config";
import hardhatToolboxViem from "@nomicfoundation/hardhat-toolbox-viem";

export default defineConfig({
  plugins: [hardhatToolboxViem],
  // Base mainnet's OP-stack upgrade timestamps, so a fork can execute its blocks. Upgrades newer than the
  // newest one EDR knows (isthmus) run under isthmus rules, which is enough for these contracts.
  chainDescriptors: {
    8453: {
      name: "Base",
      chainType: "op",
      hardforkHistory: {
        bedrock: { blockNumber: 0 },
        regolith: { blockNumber: 0 },
        canyon: { timestamp: 1704992401 },
        ecotone: { timestamp: 1710374401 },
        fjord: { timestamp: 1720627201 },
        granite: { timestamp: 1726070401 },
        holocene: { timestamp: 1736445601 },
        isthmus: { timestamp: 1746806401 },
      },
    },
  },
  solidity: {
    profiles: {
      default: {
        version: "0.8.28",
        settings: {
          optimizer: { enabled: true, runs: 200 },
          evmVersion: "cancun",
        },
      },
      production: {
        version: "0.8.28",
        settings: {
          optimizer: { enabled: true, runs: 200 },
          evmVersion: "cancun",
        },
      },
    },
  },
  networks: {
    // The in-process simulated network ("default") is built in and used by
    // `hardhat test` / `hardhat run` when no --network is given.
    // A locally running `npx hardhat node`.
    localhost: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8545",
    },
    // In-process fork of Base mainnet: real USDC and real chain state, no real funds or keys.
    // Used by scripts/fork-check.ts. Override the RPC with BASE_RPC_URL.
    baseFork: {
      type: "edr-simulated",
      chainType: "op",
      chainId: 8453,
      forking: { url: process.env.BASE_RPC_URL ?? "https://mainnet.base.org" },
    },
    // REAL Base mainnet. Used only by scripts/deploy-mainnet.ts, run by the operator. The key is read from
    // Hardhat's encrypted keystore (`npx hardhat keystore set BASE_DEPLOYER_KEY`), never from a file.
    base: {
      type: "http",
      chainType: "op",
      chainId: 8453,
      url: configVariable("BASE_RPC_URL", { default: "https://mainnet.base.org" }),
      accounts: [configVariable("BASE_DEPLOYER_KEY")],
    },
  },
  test: {
    solidity: {
      fuzz: { runs: 256 },
    },
  },
});
