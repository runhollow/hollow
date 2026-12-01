import assert from "node:assert/strict";
import { parseEventLogs, parseSignature, type Abi, type Hash } from "viem";

export const ONE_HOUR = 3600n;
export const ONE_DAY = 86_400n;
export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as const;
export const ZERO_HASH = "0x0000000000000000000000000000000000000000000000000000000000000000" as const;

/**
 * Deterministic PRNG (mulberry32) so randomized tests are reproducible.
 * Override the seed with HOLLOW_TEST_SEED=<int>.
 */
export function makeRng(label: string) {
  const envSeed = process.env.HOLLOW_TEST_SEED;
  let seed = envSeed !== undefined ? Number(envSeed) : hashLabel(label);
  const next = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    /** float in [0,1) */
    next,
    /** integer in [min, max] */
    int(min: number, max: number) {
      return min + Math.floor(next() * (max - min + 1));
    },
    /** bigint in [min, max] */
    big(min: bigint, max: bigint) {
      const span = max - min + 1n;
      let r = 0n;
      for (let i = 0; i < 4; i++) r = (r << 32n) | BigInt(Math.floor(next() * 4294967296));
      return min + (r % span);
    },
    pick<T>(arr: readonly T[]): T {
      return arr[Math.floor(next() * arr.length)];
    },
    bytes32(): `0x${string}` {
      let s = "0x";
      for (let i = 0; i < 32; i++) s += Math.floor(next() * 256).toString(16).padStart(2, "0");
      return s as `0x${string}`;
    },
  };
}

function hashLabel(label: string): number {
  let h = 2166136261;
  for (let i = 0; i < label.length; i++) {
    h ^= label.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Asserts that a deployment (or any call) rejects with the given custom error name. */
export async function expectRevertName(p: Promise<unknown>, errorName: string) {
  await assert.rejects(p, (e: unknown) => {
    let c: any = e;
    for (let i = 0; c && i < 8; i++, c = c.cause) {
      const text = `${c.message ?? ""} ${c.details ?? ""} ${c.shortMessage ?? ""}`;
      if (text.includes(errorName)) return true;
    }
    throw new Error(`expected revert with ${errorName}, got: ${(e as Error)?.message}`);
  });
}

/** Decodes the first `eventName` log from a transaction receipt. */
export async function getEventArgs<TAbi extends Abi>(
  publicClient: { waitForTransactionReceipt: (a: { hash: Hash }) => Promise<any> },
  hash: Hash,
  abi: TAbi,
  eventName: string,
): Promise<any> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const logs = parseEventLogs({ abi, logs: receipt.logs, eventName: eventName as any });
  assert.ok(logs.length > 0, `event ${eventName} not found`);
  return (logs[0] as any).args;
}

/** Timestamp of the block that included `hash`. */
export async function txTimestamp(publicClient: any, hash: Hash): Promise<bigint> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const block = await publicClient.getBlock({ blockNumber: receipt.blockNumber });
  return block.timestamp;
}

/** Signs an EIP-2612 permit with a hardhat wallet client and returns {v,r,s}. */
export async function signPermit(
  wallet: any,
  token: { address: `0x${string}`; read: any },
  name: string,
  spender: `0x${string}`,
  value: bigint,
  deadline: bigint,
) {
  const nonce = await token.read.nonces([wallet.account.address]);
  const sig = await wallet.signTypedData({
    domain: { name, version: "1", chainId: 31337, verifyingContract: token.address },
    types: {
      Permit: [
        { name: "owner", type: "address" },
        { name: "spender", type: "address" },
        { name: "value", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Permit",
    message: { owner: wallet.account.address, spender, value, nonce, deadline },
  });
  return parseSignature(sig);
}
