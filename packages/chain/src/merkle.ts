// Merkle trees compatible with OpenZeppelin StandardMerkleTree / MerkleProof (sorted pairs, double-hashed leaves).
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { concat, encodeAbiParameters, keccak256, parseAbiParameters, toHex, type Hex } from "viem";

// ---------- receipts: one leaf per settled call, anchored once per epoch ----------
export const RECEIPT_TYPES = ["bytes32", "bytes32", "string", "uint32", "uint64", "uint64", "uint64", "uint64", "uint64"] as const;
export type ReceiptFields = {
  callId: Hex;        // keccak256 of the call uuid
  accountHash: Hex;   // HMAC of the account id: the chain never learns who made the call
  model: string;
  priceVersion: number;
  tokIn: string;      // decimal strings: JSON safe, exact
  tokOut: string;
  units: string;
  costMicro: string;
  epoch: string;
};
export const receiptTuple = (f: ReceiptFields) =>
  [f.callId, f.accountHash, f.model, f.priceVersion, f.tokIn, f.tokOut, f.units, f.costMicro, f.epoch] as const;

/** OZ standard leaf: keccak256(bytes.concat(keccak256(abi.encode(values)))). */
export function standardLeaf(types: readonly string[], values: readonly unknown[]): Hex {
  const inner = keccak256(encodeAbiParameters(parseAbiParameters(types.join(",")), values as never));
  return keccak256(concat([inner]));
}
export const receiptLeaf = (f: ReceiptFields) => standardLeaf(RECEIPT_TYPES, receiptTuple(f));
export const callIdHash = (uuid: string) => keccak256(toHex(uuid));

export function buildReceiptsTree(rows: ReceiptFields[]) {
  const tree = StandardMerkleTree.of(rows.map((r) => [...receiptTuple(r)]), [...RECEIPT_TYPES]);
  return { root: tree.root as Hex, dump: tree.dump(), count: rows.length };
}

// ---------- rewards: (epoch, address, amountMicro), claimed on RewardsDistributor ----------
export const REWARD_TYPES = ["uint64", "address", "uint256"] as const;
export type RewardAlloc = { address: Hex; amountMicro: bigint };

export function buildRewardsTree(epoch: bigint, allocs: RewardAlloc[]) {
  const tree = StandardMerkleTree.of(
    allocs.map((a) => [epoch.toString(), a.address, a.amountMicro.toString()]),
    [...REWARD_TYPES],
  );
  return { root: tree.root as Hex, dump: tree.dump(), total: allocs.reduce((s, a) => s + a.amountMicro, 0n) };
}

/** Proof for a value in a dumped tree (the dump is what the DB stores per epoch). */
export function proofFromDump(dump: unknown, match: (value: readonly unknown[]) => boolean) {
  const tree = StandardMerkleTree.load(dump as never);
  for (const [i, v] of tree.entries()) if (match(v as unknown[])) return { proof: tree.getProof(i) as Hex[], leaf: tree.leafHash(v) as Hex, root: tree.root as Hex };
  return null;
}

/** Pure OZ MerkleProof.verify (sorted pair hashing). Used by the SDK so users can check without trusting us. */
export function verifyProof(leaf: Hex, proof: Hex[], root: Hex): boolean {
  let h = leaf;
  for (const p of proof) h = BigInt(h) < BigInt(p) ? keccak256(concat([h, p])) : keccak256(concat([p, h]));
  return h.toLowerCase() === root.toLowerCase();
}
