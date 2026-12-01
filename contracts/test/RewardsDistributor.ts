import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { encodeAbiParameters, keccak256, type Hex } from "viem";
import { expectRevertName, makeRng, ONE_DAY, ONE_HOUR, txTimestamp, ZERO_ADDRESS, ZERO_HASH } from "./helpers.js";

const { viem, networkHelpers } = await network.create();
const LEAF_TYPES = ["uint64", "address", "uint256"];

type Entry = [bigint, Hex, bigint];

function buildTree(entries: Entry[]) {
  // StandardMerkleTree accepts bigint/strings for uint values.
  const tree = StandardMerkleTree.of(
    entries.map(([e, a, v]) => [e.toString(), a, v.toString()]),
    LEAF_TYPES,
  );
  const proofOf = (account: Hex) => {
    for (const [i, v] of tree.entries()) {
      if ((v[1] as string).toLowerCase() === account.toLowerCase()) return tree.getProof(i) as Hex[];
    }
    throw new Error("not in tree");
  };
  return { tree, root: tree.root as Hex, proofOf };
}

async function deployFixture() {
  const [owner, signer, alice, bob, carol, relayer] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const rd = await viem.deployContract("RewardsDistributor", [owner.account.address, signer.account.address, ONE_HOUR]);
  return { rd, owner, signer, alice, bob, carol, relayer, publicClient };
}

describe("RewardsDistributor", () => {
  it("leaf encoding is identical to OZ StandardMerkleTree (uint64,address,uint256)", async () => {
    const { alice } = await networkHelpers.loadFixture(deployFixture);
    const entry: Entry = [7n, alice.account.address, 123n];
    const { tree } = buildTree([entry, [7n, ZERO_ADDRESS, 1n]]);
    const manual = keccak256(
      keccak256(encodeAbiParameters([{ type: "uint64" }, { type: "address" }, { type: "uint256" }], entry)),
    );
    assert.equal(tree.leafHash(["7", alice.account.address, "123"]), manual);
  });

  describe("constructor & admin", () => {
    it("constructor validation", async () => {
      const [owner, signer] = await viem.getWalletClients();
      await expectRevertName(viem.deployContract("RewardsDistributor", [owner.account.address, ZERO_ADDRESS, 0n]), "ZeroAddress");
      await expectRevertName(
        viem.deployContract("RewardsDistributor", [owner.account.address, signer.account.address, 7n * ONE_DAY + 1n]),
        "ChallengeWindowTooLong",
      );
      const rd = await viem.deployContract("RewardsDistributor", [owner.account.address, signer.account.address, 7n * ONE_DAY]);
      assert.equal(await rd.read.challengeWindow(), 7n * ONE_DAY);
      assert.equal((await rd.read.signer()).toLowerCase(), signer.account.address);
    });

    it("setSigner / setChallengeWindow / pause: onlyOwner + validation + events", async () => {
      const { rd, alice, signer } = await networkHelpers.loadFixture(deployFixture);
      const as = { account: alice.account };
      for (const p of [
        rd.write.setSigner([alice.account.address], as),
        rd.write.setChallengeWindow([1n], as),
        rd.write.pause(as),
        rd.write.unpause(as),
        rd.write.revokeRoot([1n], as),
      ]) {
        await viem.assertions.revertWithCustomError(p, rd, "OwnableUnauthorizedAccount");
      }
      await viem.assertions.revertWithCustomError(rd.write.setSigner([ZERO_ADDRESS]), rd, "ZeroAddress");
      await viem.assertions.revertWithCustomError(rd.write.setChallengeWindow([7n * ONE_DAY + 1n]), rd, "ChallengeWindowTooLong");
      await viem.assertions.emitWithArgs(rd.write.setChallengeWindow([0n]), rd, "ChallengeWindowUpdated", [0n]);
      await viem.assertions.emitWithArgs(rd.write.setSigner([alice.account.address]), rd, "SignerUpdated", [
        signer.account.address,
        alice.account.address,
      ]);
      // old signer can no longer post
      await viem.assertions.revertWithCustomError(rd.write.postRoot([1n, keccak256(encodeAbiParameters([{ type: "string" }], ["r"])), 1n], { account: signer.account }), rd, "NotSigner");
    });
  });

  describe("postRoot / revokeRoot", () => {
    it("posts once per epoch with claimableAt = now + window", async () => {
      const { rd, signer, alice, publicClient } = await networkHelpers.loadFixture(deployFixture);
      const { root } = buildTree([[1n, alice.account.address, 10n]]);
      const hash = await rd.write.postRoot([1n, root, 10n], { account: signer.account });
      const ts = await txTimestamp(publicClient, hash);
      const [r, total, claimed, claimableAt] = await rd.read.epochs([1n]);
      assert.deepEqual([r, total, claimed, claimableAt], [root, 10n, 0n, ts + ONE_HOUR]);
      await viem.assertions.revertWithCustomErrorWithArgs(
        rd.write.postRoot([1n, root, 10n], { account: signer.account }),
        rd,
        "EpochAlreadyPosted",
        [1n],
      );
    });

    it("emits RootPosted(epoch, root, total, claimableAt)", async () => {
      const { rd, signer, alice } = await networkHelpers.loadFixture(deployFixture);
      const { root } = buildTree([[2n, alice.account.address, 10n]]);
      const next = BigInt(await networkHelpers.time.latest()) + 5n;
      await networkHelpers.time.setNextBlockTimestamp(next);
      await viem.assertions.emitWithArgs(rd.write.postRoot([2n, root, 10n], { account: signer.account }), rd, "RootPosted", [
        2n,
        root,
        10n,
        next + ONE_HOUR,
      ]);
    });

    it("postRoot reverts: not signer, zero root, zero total, paused", async () => {
      const { rd, signer, alice } = await networkHelpers.loadFixture(deployFixture);
      const { root } = buildTree([[1n, alice.account.address, 10n]]);
      await viem.assertions.revertWithCustomErrorWithArgs(rd.write.postRoot([1n, root, 10n], { account: alice.account }), rd, "NotSigner", [
        alice.account.address,
      ]);
      await viem.assertions.revertWithCustomError(rd.write.postRoot([1n, ZERO_HASH, 10n], { account: signer.account }), rd, "ZeroRoot");
      await viem.assertions.revertWithCustomError(rd.write.postRoot([1n, root, 0n], { account: signer.account }), rd, "ZeroAmount");
      await rd.write.pause();
      await viem.assertions.revertWithCustomError(rd.write.postRoot([1n, root, 10n], { account: signer.account }), rd, "EnforcedPause");
    });

    it("revoke before claims allows re-posting; old proofs fail on the new root", async () => {
      const { rd, signer, alice, bob } = await networkHelpers.loadFixture(deployFixture);
      const bad = buildTree([
        [1n, alice.account.address, 1_000_000n],
        [1n, bob.account.address, 1n],
      ]);
      await rd.write.postRoot([1n, bad.root, 1_000_001n], { account: signer.account });
      await viem.assertions.emitWithArgs(rd.write.revokeRoot([1n]), rd, "RootRevoked", [1n]);
      await viem.assertions.revertWithCustomError(rd.write.revokeRoot([1n]), rd, "EpochNotPosted");
      const good = buildTree([
        [1n, alice.account.address, 10n],
        [1n, bob.account.address, 20n],
      ]);
      await rd.write.postRoot([1n, good.root, 30n], { account: signer.account });
      await networkHelpers.time.increase(ONE_HOUR);
      await viem.assertions.revertWithCustomError(
        rd.write.claim([1n, alice.account.address, 1_000_000n, bad.proofOf(alice.account.address)]),
        rd,
        "InvalidProof",
      );
      await rd.write.claim([1n, alice.account.address, 10n, good.proofOf(alice.account.address)]);
      await viem.assertions.revertWithCustomErrorWithArgs(rd.write.revokeRoot([1n]), rd, "EpochHasClaims", [1n]);
    });

    it("revoke works while paused; revoking an unknown epoch reverts", async () => {
      const { rd, signer, alice } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomErrorWithArgs(rd.write.revokeRoot([9n]), rd, "EpochNotPosted", [9n]);
      const { root } = buildTree([[9n, alice.account.address, 10n]]);
      await rd.write.postRoot([9n, root, 10n], { account: signer.account });
      await rd.write.pause();
      await rd.write.revokeRoot([9n]);
      assert.equal((await rd.read.epochs([9n]))[0], ZERO_HASH);
    });
  });

  describe("claim", () => {
    async function posted() {
      const f = await networkHelpers.loadFixture(deployFixture);
      const t = buildTree([
        [5n, f.alice.account.address, 100n],
        [5n, f.bob.account.address, 250n],
        [5n, f.carol.account.address, 650n],
      ]);
      await f.rd.write.postRoot([5n, t.root, 1000n], { account: f.signer.account });
      return { ...f, t };
    }

    it("anyone can submit after the challenge window; CreditClaimed; no double-claim", async () => {
      const { rd, t, alice, relayer } = await posted();
      const proof = t.proofOf(alice.account.address);
      const [, , , claimableAt] = await rd.read.epochs([5n]);
      await viem.assertions.revertWithCustomErrorWithArgs(
        rd.write.claim([5n, alice.account.address, 100n, proof], { account: relayer.account }),
        rd,
        "ClaimNotOpen",
        [5n, claimableAt],
      );
      await networkHelpers.time.increaseTo(claimableAt - 1n); // next block == claimableAt
      await viem.assertions.emitWithArgs(
        rd.write.claim([5n, alice.account.address, 100n, proof], { account: relayer.account }),
        rd,
        "CreditClaimed",
        [5n, alice.account.address, 100n],
      );
      assert.equal(await rd.read.claimed([5n, alice.account.address]), true);
      assert.equal((await rd.read.epochs([5n]))[2], 100n);
      await viem.assertions.revertWithCustomErrorWithArgs(
        rd.write.claim([5n, alice.account.address, 100n, proof]),
        rd,
        "AlreadyClaimed",
        [5n, alice.account.address],
      );
    });

    it("reverts: zero amount, unknown epoch, wrong amount/account/epoch proof, paused", async () => {
      const { rd, t, alice, bob, owner } = await posted();
      await networkHelpers.time.increase(ONE_HOUR);
      const proof = t.proofOf(alice.account.address);
      await viem.assertions.revertWithCustomError(rd.write.claim([5n, alice.account.address, 0n, proof]), rd, "ZeroAmount");
      await viem.assertions.revertWithCustomErrorWithArgs(rd.write.claim([6n, alice.account.address, 100n, proof]), rd, "EpochNotPosted", [6n]);
      await viem.assertions.revertWithCustomError(rd.write.claim([5n, alice.account.address, 101n, proof]), rd, "InvalidProof");
      await viem.assertions.revertWithCustomError(rd.write.claim([5n, bob.account.address, 100n, proof]), rd, "InvalidProof");
      await viem.assertions.revertWithCustomError(rd.write.claim([5n, owner.account.address, 100n, proof]), rd, "InvalidProof");
      await viem.assertions.revertWithCustomError(rd.write.claim([5n, alice.account.address, 100n, []]), rd, "InvalidProof");
      await rd.write.pause();
      await viem.assertions.revertWithCustomError(rd.write.claim([5n, alice.account.address, 100n, proof]), rd, "EnforcedPause");
      await rd.write.unpause();
      await rd.write.claim([5n, alice.account.address, 100n, proof]);
    });

    it("a leaf from another epoch is rejected (epoch is part of the leaf)", async () => {
      const { rd, signer, alice } = await networkHelpers.loadFixture(deployFixture);
      const t1 = buildTree([
        [1n, alice.account.address, 10n],
        [1n, ZERO_ADDRESS, 1n],
      ]);
      // epoch 2 is posted with the same root as epoch 1
      await rd.write.postRoot([2n, t1.root, 100n], { account: signer.account });
      await networkHelpers.time.increase(ONE_HOUR);
      await viem.assertions.revertWithCustomError(
        rd.write.claim([2n, alice.account.address, 10n, t1.proofOf(alice.account.address)]),
        rd,
        "InvalidProof",
      );
    });

    it("total claimed can never exceed the posted total", async () => {
      const { rd, signer, alice, bob } = await networkHelpers.loadFixture(deployFixture);
      const t = buildTree([
        [3n, alice.account.address, 60n],
        [3n, bob.account.address, 60n],
      ]);
      await rd.write.postRoot([3n, t.root, 100n], { account: signer.account }); // tree sums to 120 > 100
      await networkHelpers.time.increase(ONE_HOUR);
      await rd.write.claim([3n, alice.account.address, 60n, t.proofOf(alice.account.address)]);
      await viem.assertions.revertWithCustomErrorWithArgs(
        rd.write.claim([3n, bob.account.address, 60n, t.proofOf(bob.account.address)]),
        rd,
        "ExceedsEpochTotal",
        [3n, 120n, 100n],
      );
      assert.equal((await rd.read.epochs([3n]))[2], 60n);
    });
  });

  describe("randomized", () => {
    it("random trees: every entry claims exactly once, sum(claimed) <= total, random forgeries fail", async () => {
      const { rd, signer } = await networkHelpers.loadFixture(deployFixture);
      await rd.write.setChallengeWindow([0n]);
      const rng = makeRng("RewardsDistributor.random");
      for (let epoch = 1n; epoch <= 4n; epoch++) {
        const n = rng.int(1, 40);
        const entries: Entry[] = [];
        const seen = new Set<string>();
        while (entries.length < n) {
          const addr = ("0x" + rng.bytes32().slice(26)) as Hex;
          if (seen.has(addr)) continue;
          seen.add(addr);
          entries.push([epoch, addr, rng.big(1n, 10n ** 24n)]);
        }
        const sum = entries.reduce((s, e) => s + e[2], 0n);
        // sometimes the posted total is lower than the tree sum (a buggy/malicious root)
        const total = rng.next() < 0.3 ? rng.big(1n, sum) : sum;
        const t = buildTree(entries);
        await rd.write.postRoot([epoch, t.root, total], { account: signer.account });
        let claimedSum = 0n;
        const order = [...entries].sort(() => rng.next() - 0.5);
        for (const [e, addr, amt] of order) {
          const proof = t.proofOf(addr);
          if (rng.next() < 0.3) {
            await viem.assertions.revertWithCustomError(rd.write.claim([e, addr, amt + 1n, proof]), rd, "InvalidProof");
          }
          if (claimedSum + amt > total) {
            await viem.assertions.revertWithCustomError(rd.write.claim([e, addr, amt, proof]), rd, "ExceedsEpochTotal");
            continue;
          }
          await rd.write.claim([e, addr, amt, proof]);
          claimedSum += amt;
          await viem.assertions.revertWithCustomError(rd.write.claim([e, addr, amt, proof]), rd, "AlreadyClaimed");
          const onchain = (await rd.read.epochs([epoch]))[2];
          assert.equal(onchain, claimedSum);
          assert.ok(onchain <= total);
        }
        if (total === sum) assert.equal(claimedSum, sum);
      }
    });
  });
});
