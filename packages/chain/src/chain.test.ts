import { describe, expect, it } from "vitest";
import { generateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { mnemonicToAccount, privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress, keccak256, toHex } from "viem";
import {
  accountRef, allocate, buildReceiptsTree, buildRewardsTree, decodePayment, depositAddressFromXpub, depositPrivateKey, encodePayment,
  priceFromTick, proofFromDump, receiptLeaf, receiptTuple, RECEIPT_TYPES, recoverWithdrawalSigner, requirements, signWithdrawal,
  TRANSFER_WITH_AUTH_TYPES, twab, uuidFromRef, verifyPayment, verifyProof, xpubFromMnemonic, type ReceiptFields,
} from "./index";

const receipt = (i: number): ReceiptFields => ({
  callId: keccak256(toHex(`call-${i}`)), accountHash: keccak256(toHex(`acct-${i % 3}`)), model: "m", priceVersion: 1,
  tokIn: String(100 + i), tokOut: String(50 + i), units: "0", costMicro: String(1000 * i), epoch: "7",
});

describe("hd deposit addresses", () => {
  it("xpub derivation matches the mnemonic's own child accounts, and the signer key matches", () => {
    const m = generateMnemonic(wordlist);
    const xpub = xpubFromMnemonic(m);
    for (const i of [0, 1, 7, 1000]) {
      const expected = mnemonicToAccount(m, { addressIndex: i }).address;
      expect(depositAddressFromXpub(xpub, i)).toBe(expected);
      expect(privateKeyToAccount(depositPrivateKey(m, i)).address).toBe(expected);
    }
  });
});

describe("merkle", () => {
  it("receipt leaves equal OZ StandardMerkleTree leaves and proofs verify", () => {
    const rows = Array.from({ length: 9 }, (_, i) => receipt(i + 1));
    const t = buildReceiptsTree(rows);
    const oz = StandardMerkleTree.of(rows.map((r) => [...receiptTuple(r)]), [...RECEIPT_TYPES]);
    expect(t.root).toBe(oz.root);
    const p = proofFromDump(t.dump, (v) => v[0] === rows[4].callId)!;
    expect(p.leaf).toBe(receiptLeaf(rows[4]));
    expect(verifyProof(p.leaf, p.proof, t.root)).toBe(true);
    expect(verifyProof(receiptLeaf({ ...rows[4], costMicro: "1" }), p.proof, t.root)).toBe(false);
  });

  it("rewards tree proofs verify", () => {
    const allocs = [1, 2, 3].map((i) => ({ address: getAddress(privateKeyToAccount(generatePrivateKey()).address), amountMicro: BigInt(i * 1_000_000) }));
    const t = buildRewardsTree(5n, allocs);
    expect(t.total).toBe(6_000_000n);
    const p = proofFromDump(t.dump, (v) => v[1] === allocs[1].address)!;
    expect(verifyProof(p.leaf, p.proof, t.root)).toBe(true);
  });
});

describe("twab", () => {
  it("buying right before the epoch ends earns almost nothing", () => {
    const start = 0, end = 86_400;
    const patient = twab([{ time: -10, delta: 1000n }], start, end);
    const sniper = twab([{ time: end - 60, delta: 1_000_000n }], start, end);
    expect(patient).toBe(1000n);
    expect(sniper).toBe((1_000_000n * 60n) / 86_400n); // 694 — less than the patient holder with 1000x less stake
    expect(sniper < patient).toBe(true);
  });
  it("allocates pro rata with a per-address cap", () => {
    const a = allocate(new Map([["0xa", 100n], ["0xb", 300n], ["0xc", 1n]]), 1000n, 10n, 5000);
    expect(a).toEqual([{ address: "0xa", amountMicro: 250n }, { address: "0xb", amountMicro: 500n }]);
  });
});

describe("withdrawal vouchers", () => {
  it("recover the signer and reject tampering or another chain", async () => {
    const signer = privateKeyToAccount(generatePrivateKey());
    const gw = getAddress("0x" + "11".repeat(20));
    const w = { account: getAddress("0x" + "22".repeat(20)), token: getAddress("0x" + "33".repeat(20)), amount: 5_000_000n, nonce: 42n, deadline: 2_000_000_000n };
    const sig = await signWithdrawal(signer, 8453, gw, w);
    expect(await recoverWithdrawalSigner(8453, gw, w, sig)).toBe(signer.address);
    expect(await recoverWithdrawalSigner(8453, gw, { ...w, amount: 6_000_000n }, sig)).not.toBe(signer.address);
    expect(await recoverWithdrawalSigner(1, gw, w, sig)).not.toBe(signer.address);
  });
});

describe("x402", () => {
  it("verifies a signed EIP-3009 authorization and rejects underpayment", async () => {
    const payer = privateKeyToAccount(generatePrivateKey());
    const asset = getAddress("0x" + "44".repeat(20)), payTo = getAddress("0x" + "55".repeat(20));
    const req = requirements({ chainId: 8453, asset, payTo, amount: 50_000n, resource: "/v1/chat/completions", name: "USD Coin", version: "2" });
    const now = Math.floor(Date.now() / 1000);
    const auth = { from: payer.address, to: payTo, value: "100000", validAfter: "0", validBefore: String(now + 300), nonce: keccak256(toHex("n1")) };
    const signature = await payer.signTypedData({
      domain: { name: "USD Coin", version: "2", chainId: 8453, verifyingContract: asset }, types: TRANSFER_WITH_AUTH_TYPES, primaryType: "TransferWithAuthorization",
      message: { ...auth, value: 100000n, validAfter: 0n, validBefore: BigInt(auth.validBefore) },
    });
    const header = encodePayment({ x402Version: 1, scheme: "exact", network: "base", payload: { signature, authorization: auth } });
    const ok = await verifyPayment(decodePayment(header), req, 8453);
    expect(ok).toMatchObject({ ok: true, payer: payer.address, value: 100000n });
    const low = await verifyPayment(decodePayment(header), { ...req, maxAmountRequired: "200000" }, 8453);
    expect(low).toMatchObject({ ok: false, reason: "amount too low" });
  });
});

describe("misc", () => {
  it("accountRef round-trips", () => {
    const u = "123e4567-e89b-12d3-a456-426614174000";
    expect(uuidFromRef(accountRef(u))).toBe(u);
    expect(uuidFromRef(("0x" + "ff".repeat(32)) as `0x${string}`)).toBeNull();
  });
  it("prices from a TWAP tick", () => {
    // tick 0, token 18dp vs stable 6dp, token is token0 → 1 base unit : 1 base unit → 1e12 stable per token? no: 1e-12 * 1e12 scaling
    expect(priceFromTick(0, true, 6, 6)).toBeCloseTo(1, 9);
    expect(priceFromTick(Math.log(2) / Math.log(1.0001), true, 6, 6)).toBeCloseTo(2, 6);
    expect(priceFromTick(Math.log(2) / Math.log(1.0001), false, 6, 6)).toBeCloseTo(0.5, 6);
  });
});
