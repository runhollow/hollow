// Chains the dApp can use, from NEXT_PUBLIC_CHAINS (the same JSON shape as the API's CHAINS_JSON).
// Without it the app still works; on-chain actions show "not configured on this deployment".
import { defineChain, type Chain, type Hex } from "viem";

export type ChainCfg = {
  id: number; name: string; rpcs: string[]; explorer?: string;
  contracts: { vault?: Hex; gateway?: Hex; staking?: Hex; rewards?: Hex; anchor?: Hex };
  stables: { symbol: string; address: Hex; decimals: number }[];
  token?: { symbol: string; address: Hex; decimals: number };
};

function read(): ChainCfg[] {
  const raw = process.env.NEXT_PUBLIC_CHAINS;
  if (!raw) return [];
  try { return JSON.parse(raw) as ChainCfg[]; } catch { console.warn("NEXT_PUBLIC_CHAINS is not valid JSON"); return []; }
}

export const CHAINS: ChainCfg[] = read();
export const chainCfg = (id: number | undefined) => CHAINS.find((c) => c.id === id);

export const viemChains: Chain[] = CHAINS.map((c) =>
  defineChain({
    id: c.id, name: c.name, nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: c.rpcs } },
    ...(c.explorer ? { blockExplorers: { default: { name: "Explorer", url: c.explorer } } } : {}),
  }),
);

export const explorerTx = (chainId: number, tx: string) => {
  const e = chainCfg(chainId)?.explorer;
  return e ? `${e.replace(/\/$/, "")}/tx/${tx}` : null;
};
export const explorerAddress = (chainId: number, a: string) => {
  const e = chainCfg(chainId)?.explorer;
  return e ? `${e.replace(/\/$/, "")}/address/${a}` : null;
};

export const TEE_TRUST = {
  vendors: (process.env.NEXT_PUBLIC_TEE_VENDORS ?? "").split(",").map((s) => s.trim()).filter(Boolean) as Hex[],
  measurements: (process.env.NEXT_PUBLIC_TEE_MEASUREMENTS ?? "").split(",").map((s) => s.trim()).filter(Boolean) as Hex[],
};
