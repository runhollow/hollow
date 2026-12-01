// Token price for token deposits, in micro-USD per whole token. Sources:
//   fixed:<usd>                                     — set by an operator
//   univ3:<pool>:<seconds>:<tokenIs0 0|1>:<tokenDecimals>:<stableDecimals> — Uniswap v3 TWAP against a USD stablecoin
//   none                                            — unknown: token deposits wait for manual review
import type { PublicClient } from "viem";
import { univ3PoolAbi } from "./abis";

/** Pure: price of token in stable units from an average tick. */
export function priceFromTick(avgTick: number, tokenIs0: boolean, tokenDecimals: number, stableDecimals: number): number {
  const raw = Math.pow(1.0001, avgTick); // token1 per token0, in base units
  const p0 = raw * Math.pow(10, (tokenIs0 ? tokenDecimals : stableDecimals) - (tokenIs0 ? stableDecimals : tokenDecimals));
  return tokenIs0 ? p0 : 1 / p0;
}

export async function tokenPriceMicro(source: string, client: Pick<PublicClient, "readContract"> | null): Promise<bigint | null> {
  const [kind, ...rest] = source.split(":");
  if (kind === "fixed") {
    const usd = Number(rest[0]);
    return usd > 0 ? BigInt(Math.floor(usd * 1e6)) : null;
  }
  if (kind === "univ3" && client) {
    const [pool, secs, is0, tdec, sdec] = rest;
    const window = Number(secs);
    const [cums] = (await client.readContract({ address: pool as `0x${string}`, abi: univ3PoolAbi, functionName: "observe", args: [[window, 0]] })) as readonly [readonly bigint[], readonly bigint[]];
    const avgTick = Number(cums[1] - cums[0]) / window;
    const p = priceFromTick(avgTick, is0 === "1", Number(tdec), Number(sdec));
    if (!Number.isFinite(p) || p <= 0) return null;
    return BigInt(Math.floor(p * 1e6));
  }
  return null;
}
