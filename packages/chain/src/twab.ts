// Time-weighted average balance. Rewards use the average over the whole epoch, so staking right before the
// epoch closes earns almost nothing (the snapshot-gaming hole of a balance-at-sweep-time design).
export type BalanceEvent = { time: number; delta: bigint }; // seconds

/** Average balance over [start, end) given every event for one address (any time, any order). */
export function twab(events: BalanceEvent[], start: number, end: number): bigint {
  if (end <= start) return 0n;
  const sorted = [...events].sort((a, b) => a.time - b.time);
  let bal = 0n;
  for (const e of sorted) if (e.time < start) bal += e.delta;
  let t = start;
  let area = 0n;
  for (const e of sorted) {
    if (e.time < start) continue;
    if (e.time >= end) break;
    area += bal * BigInt(e.time - t);
    bal += e.delta;
    t = e.time;
  }
  area += bal * BigInt(end - t);
  return area / BigInt(end - start);
}

/**
 * Split a pool pro rata by TWAB among addresses whose TWAB >= min, capping any single address at maxShareBps
 * of the pool. The amount left by caps is not redistributed (it stays in the pool): simple and sybil-neutral.
 */
export function allocate(twabs: Map<string, bigint>, pool: bigint, min: bigint, maxShareBps: number) {
  const eligible = [...twabs].filter(([, v]) => v >= min && v > 0n);
  const total = eligible.reduce((s, [, v]) => s + v, 0n);
  if (!total || pool <= 0n) return [];
  const cap = (pool * BigInt(maxShareBps)) / 10_000n;
  return eligible
    .map(([address, v]) => {
      const share = (pool * v) / total;
      return { address, amountMicro: share > cap ? cap : share };
    })
    .filter((a) => a.amountMicro > 0n)
    .sort((a, b) => (a.address < b.address ? -1 : 1));
}
