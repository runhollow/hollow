import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { keccak256, toHex, type Hex } from "viem";
import { expectRevertName, makeRng, txTimestamp, ZERO_ADDRESS, ZERO_HASH } from "./helpers.js";

const { viem, networkHelpers } = await network.create();
const ROOT_A = keccak256(toHex("root-a"));
const ROOT_B = keccak256(toHex("root-b"));

async function deployFixture() {
  const [owner, signer, alice] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const anchor = await viem.deployContract("ReceiptAnchor", [owner.account.address, signer.account.address]);
  return { anchor, owner, signer, alice, publicClient };
}

describe("ReceiptAnchor", () => {
  it("constructor validation", async () => {
    const [owner] = await viem.getWalletClients();
    await expectRevertName(viem.deployContract("ReceiptAnchor", [owner.account.address, ZERO_ADDRESS]), "ZeroAddress");
    await expectRevertName(viem.deployContract("ReceiptAnchor", [ZERO_ADDRESS, owner.account.address]), "OwnableInvalidOwner");
  });

  it("anchor stores root/count, emits Anchored, updates latestEpoch", async () => {
    const { anchor, signer, publicClient } = await networkHelpers.loadFixture(deployFixture);
    assert.equal(await anchor.read.latestEpoch(), 0n);
    await viem.assertions.emitWithArgs(anchor.write.anchor([1n, ROOT_A, 10n], { account: signer.account }), anchor, "Anchored", [
      1n,
      ROOT_A,
      10n,
    ]);
    const hash = await anchor.write.anchor([5n, ROOT_B, 3n], { account: signer.account });
    const ts = await txTimestamp(publicClient, hash);
    assert.equal(await anchor.read.latestEpoch(), 5n);
    assert.equal(await anchor.read.rootOf([1n]), ROOT_A);
    assert.equal(await anchor.read.rootOf([5n]), ROOT_B);
    assert.equal(await anchor.read.rootOf([3n]), ZERO_HASH);
    const a = await anchor.read.getAnchor([5n]);
    assert.deepEqual([a.root, a.count, a.anchoredAt], [ROOT_B, 3n, ts]);
  });

  it("anchor reverts: not signer, zero root, empty batch, non-increasing epoch (incl. 0, equal, lower)", async () => {
    const { anchor, signer, alice } = await networkHelpers.loadFixture(deployFixture);
    const s = { account: signer.account };
    await viem.assertions.revertWithCustomErrorWithArgs(anchor.write.anchor([1n, ROOT_A, 1n], { account: alice.account }), anchor, "NotSigner", [
      alice.account.address,
    ]);
    await viem.assertions.revertWithCustomError(anchor.write.anchor([1n, ZERO_HASH, 1n], s), anchor, "ZeroRoot");
    await viem.assertions.revertWithCustomError(anchor.write.anchor([1n, ROOT_A, 0n], s), anchor, "EmptyBatch");
    await viem.assertions.revertWithCustomErrorWithArgs(anchor.write.anchor([0n, ROOT_A, 1n], s), anchor, "EpochNotIncreasing", [0n, 0n]);
    await anchor.write.anchor([10n, ROOT_A, 1n], s);
    await viem.assertions.revertWithCustomErrorWithArgs(anchor.write.anchor([10n, ROOT_B, 1n], s), anchor, "EpochNotIncreasing", [10n, 10n]);
    await viem.assertions.revertWithCustomErrorWithArgs(anchor.write.anchor([9n, ROOT_B, 1n], s), anchor, "EpochNotIncreasing", [9n, 10n]);
    // immutable: epoch 10 still holds ROOT_A
    assert.equal(await anchor.read.rootOf([10n]), ROOT_A);
  });

  it("verify: StandardMerkleTree receipts (final double-hashed leaf)", async () => {
    const { anchor, signer } = await networkHelpers.loadFixture(deployFixture);
    const rng = makeRng("ReceiptAnchor.verify");
    const receipts = Array.from({ length: 17 }, (_, i) => [rng.bytes32(), ("0x" + rng.bytes32().slice(26)) as Hex, String(i + 1)]);
    const tree = StandardMerkleTree.of(receipts, ["bytes32", "address", "uint256"]);
    await anchor.write.anchor([1n, tree.root as Hex, BigInt(receipts.length)], { account: signer.account });
    for (const [i, v] of tree.entries()) {
      const leaf = tree.leafHash(v) as Hex;
      const proof = tree.getProof(i) as Hex[];
      assert.equal(await anchor.read.verify([1n, leaf, proof]), true);
      assert.equal(await anchor.read.verify([2n, leaf, proof]), false, "unanchored epoch");
    }
    const proof0 = tree.getProof(0) as Hex[];
    assert.equal(await anchor.read.verify([1n, keccak256(toHex("nope")), proof0]), false);
    // single-hashed leaf (not the final leaf) must not verify
    const v0 = tree.at(0)!;
    const singleHash = keccak256(tree.leafHash(v0) as Hex);
    assert.equal(await anchor.read.verify([1n, singleHash, proof0]), false);
  });

  it("setSigner: onlyOwner, zero address, event, rotation takes effect", async () => {
    const { anchor, signer, alice } = await networkHelpers.loadFixture(deployFixture);
    await viem.assertions.revertWithCustomError(
      anchor.write.setSigner([alice.account.address], { account: alice.account }),
      anchor,
      "OwnableUnauthorizedAccount",
    );
    await viem.assertions.revertWithCustomError(anchor.write.setSigner([ZERO_ADDRESS]), anchor, "ZeroAddress");
    await viem.assertions.emitWithArgs(anchor.write.setSigner([alice.account.address]), anchor, "SignerUpdated", [
      signer.account.address,
      alice.account.address,
    ]);
    await viem.assertions.revertWithCustomError(anchor.write.anchor([1n, ROOT_A, 1n], { account: signer.account }), anchor, "NotSigner");
    await anchor.write.anchor([1n, ROOT_A, 1n], { account: alice.account });
  });

  it("randomized: epochs are strictly increasing and anchors immutable", async () => {
    const { anchor, signer } = await networkHelpers.loadFixture(deployFixture);
    const rng = makeRng("ReceiptAnchor.monotonic");
    let latest = 0n;
    const roots = new Map<bigint, Hex>();
    for (let i = 0; i < 60; i++) {
      const epoch = rng.next() < 0.5 ? latest + rng.big(1n, 5n) : rng.big(0n, latest + 1n);
      const root = rng.bytes32();
      if (epoch > latest) {
        await anchor.write.anchor([epoch, root, 1n], { account: signer.account });
        roots.set(epoch, root);
        latest = epoch;
      } else {
        await viem.assertions.revertWithCustomErrorWithArgs(
          anchor.write.anchor([epoch, root, 1n], { account: signer.account }),
          anchor,
          "EpochNotIncreasing",
          [epoch, latest],
        );
      }
      assert.equal(await anchor.read.latestEpoch(), latest);
    }
    for (const [e, r] of roots) assert.equal(await anchor.read.rootOf([e]), r);
  });
});
