import { createConfig, http, injected, mock, type CreateConnectorFn } from "wagmi";
import { mainnet, type Chain } from "viem/chains";
import { CHAINS, viemChains } from "./chains";

// wagmi needs at least one chain. With none configured, mainnet is listed only so wallets can connect and sign
// in with SIWE (which needs no RPC); no transaction is ever sent to it.
const chains = (viemChains.length ? viemChains : [mainnet]) as [Chain, ...Chain[]];

// Local development only: a wallet backed by the node's unlocked accounts (Hardhat account #0), for browsers
// without a wallet extension. It needs NEXT_PUBLIC_DEV_WALLET=1 AND every configured chain to be a local dev
// chain, so it can't appear on a deployment that points at a real network.
const LOCAL_IDS = new Set([31337, 1337]);
export const DEV_WALLET =
  process.env.NEXT_PUBLIC_DEV_WALLET === "1" && CHAINS.length > 0 && CHAINS.every((c) => LOCAL_IDS.has(c.id));
const HARDHAT_0 = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

// The mock connector keeps "connected" in memory only; this flag lets it reconnect after a reload.
export const DEV_WALLET_FLAG = "hollow.devWallet";
const devWasConnected = typeof window !== "undefined" && window.localStorage.getItem(DEV_WALLET_FLAG) === "1";

const connectors: CreateConnectorFn[] = [injected({ shimDisconnect: true })];
if (DEV_WALLET) connectors.push(mock({ accounts: [HARDHAT_0], features: { reconnect: true, defaultConnected: devWasConnected } }));

export const wagmiConfig = createConfig({
  chains,
  connectors,
  transports: Object.fromEntries(chains.map((c) => [c.id, http(c.rpcUrls.default.http[0])])),
  ssr: true,
});

declare module "wagmi" {
  interface Register { config: typeof wagmiConfig }
}
