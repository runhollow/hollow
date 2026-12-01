// All money is integer micro-USD held in a bigint: 1 USD = 1_000_000n. Never use floats for balances.
export type Micro = bigint;
export const MICRO_PER_USD = 1_000_000n;

/** Exact parse of a decimal USD amount ("12.5", 12.5) into micro-USD. Rejects more than 6 decimals. */
export function usdToMicro(v: string | number): Micro {
  const s = typeof v === "number" ? v.toFixed(6) : v.trim();
  const m = /^(-)?(\d+)(?:\.(\d{1,6})\d*)?$/.exec(s);
  if (!m) throw new Error(`Not a USD amount: ${v}`);
  const [, neg, whole, frac = ""] = m;
  const micro = BigInt(whole) * MICRO_PER_USD + BigInt(frac.padEnd(6, "0"));
  return neg ? -micro : micro;
}

/** micro-USD → USD number for JSON responses (safe: display only, never fed back into balances). */
export const microToUsd = (m: Micro | number | string): number => Number(BigInt(m)) / 1e6;

export function formatUsd(m: Micro): string {
  const v = microToUsd(m);
  const d = v === 0 ? 2 : Math.abs(v) < 0.01 ? 6 : Math.abs(v) < 1 ? 4 : 2;
  return (v < 0 ? "-$" : "$") + Math.abs(v).toFixed(d);
}

/** Token base units → micro-USD at a price expressed in micro-USD per whole token. Rounds down. */
export function unitsToMicro(amountRaw: bigint, decimals: number, priceMicroPerToken: Micro = MICRO_PER_USD): Micro {
  return (amountRaw * priceMicroPerToken) / 10n ** BigInt(decimals);
}

/** micro-USD → token base units for a 1:1 stablecoin of the given decimals. Rounds down. */
export function microToUnits(m: Micro, decimals: number): bigint {
  return decimals >= 6 ? m * 10n ** BigInt(decimals - 6) : m / 10n ** BigInt(6 - decimals);
}

export const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;
export const minBig = (a: bigint, b: bigint) => (a < b ? a : b);
export const maxBig = (a: bigint, b: bigint) => (a > b ? a : b);
/** Apply a discount in basis points, rounding the discounted price up (never undercharge by rounding). */
export const applyDiscount = (m: Micro, bps: number) => ceilDiv(m * BigInt(10_000 - bps), 10_000n);
