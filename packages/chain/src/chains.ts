import { createPublicClient, defineChain, fallback, http, type PublicClient } from "viem";
import type { ChainConfig } from "@hollow/shared";

export function viemChain(c: ChainConfig) {
  return defineChain({
    id: c.id,
    name: c.name,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: c.rpcs.length ? c.rpcs : ["http://127.0.0.1:8545"] } },
  });
}

/** Public client with ordered RPC fallback. null when the chain has no RPC configured (mock mode). */
export function publicClientFor(c: ChainConfig): PublicClient | null {
  if (!c.rpcs.length) return null;
  return createPublicClient({ chain: viemChain(c), transport: fallback(c.rpcs.map((u) => http(u, { timeout: 15_000, retryCount: 1 }))) }) as PublicClient;
}

export const NETWORK_NAMES: Record<number, string> = { 8453: "base", 84532: "base-sepolia", 42161: "arbitrum", 4663: "robinhood", 31337: "hardhat" };
export const networkName = (id: number) => NETWORK_NAMES[id] ?? `eip155:${id}`;
