// Money in the UI is what it is in the ledger: integer micro-USD in a bigint (1 USD = 1_000_000n).
// The API sends { micro: "…", usd: n }; only `micro` is used for amounts, `usd` is a float convenience.

export type ApiMoney = { micro: string; usd: number };
const MICRO = 1_000_000n;

export function microFrom(v: ApiMoney | string | bigint | null | undefined): bigint {
  if (v == null) return 0n;
  if (typeof v === "bigint") return v;
  if (typeof v === "string") return BigInt(v);
  return BigInt(v.micro);
}

const group = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "$1.23", "$0.000012", "−$0.004". Shows every non-zero micro digit, and at least cents. */
export function formatMicro(v: ApiMoney | string | bigint | null | undefined, o: { compact?: boolean } = {}): string {
  const m = microFrom(v);
  const neg = m < 0n;
  const a = neg ? -m : m;
  const sign = neg ? "−" : "";
  if (o.compact && a > 0n && a < 10_000n) return `${sign}<$0.01`;
  let frac = (a % MICRO).toString().padStart(6, "0");
  frac = o.compact ? frac.slice(0, 2) : frac.replace(/0+$/, "").padEnd(2, "0");
  return `${sign}$${group((a / MICRO).toString())}.${frac}`;
}

/** Parses what a person typed ("12.5") into micro-USD, or null unless it is a positive amount with at most 6 decimals. */
export function parseUsdToMicro(input: string): bigint | null {
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(input.trim());
  if (!m) return null;
  return BigInt(m[1]!) * MICRO + BigInt((m[2] ?? "").padEnd(6, "0"));
}

export const formatTokens = (v: string | number | bigint) => group(BigInt(v).toString());

/** Catalog display prices (floats per 1M tokens or per unit). Billing itself uses the server's integers. */
export function perMillion(usd: number): string {
  return `$${usd.toFixed(usd > 0 && usd < 0.01 ? 3 : 2)}`;
}
