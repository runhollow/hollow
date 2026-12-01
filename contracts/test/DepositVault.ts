import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { keccak256, toHex } from "viem";
import {
  expectRevertName,
  getEventArgs,
  makeRng,
  ONE_HOUR,
  signPermit,
  txTimestamp,
  ZERO_ADDRESS,
  ZERO_HASH,
} from "./helpers.js";

const { viem, networkHelpers } = await network.create();
const REF = keccak256(toHex("account:alice"));

async function deployFixture() {
  const [owner, alice, bob, treasury, ...others] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const usdc = await viem.deployContract("MockStable", ["USD Coin", "USDC"]);
  const vault = await viem.deployContract("DepositVault", [owner.account.address, ONE_HOUR]);
  await vault.write.setTokenAllowed([usdc.address, true]);
  for (const w of [alice, bob, ...others]) {
    await usdc.write.mint([w.account.address, 1_000_000_000_000n]);
    await usdc.write.approve([vault.address, 2n ** 256n - 1n], { account: w.account });
  }
  return { usdc, vault, owner, alice, bob, treasury, others, publicClient };
}

async function queue(vault: any, publicClient: any, token: `0x${string}`, to: `0x${string}`, amount: bigint) {
  const hash = await vault.write.queueSweep([token, to, amount]);
  const args = await getEventArgs(publicClient, hash, vault.abi, "SweepQueued");
  return { id: args.id as `0x${string}`, eta: args.eta as bigint, hash };
}

describe("DepositVault", () => {
  describe("constructor & admin", () => {
    it("stores owner and sweepDelay; rejects delay < 1 hour", async () => {
      const { vault, owner } = await networkHelpers.loadFixture(deployFixture);
      assert.equal((await vault.read.owner()).toLowerCase(), owner.account.address);
      assert.equal(await vault.read.sweepDelay(), ONE_HOUR);
      await expectRevertName(viem.deployContract("DepositVault", [owner.account.address, ONE_HOUR - 1n]), "SweepDelayTooShort");
      await expectRevertName(viem.deployContract("DepositVault", [ZERO_ADDRESS, ONE_HOUR]), "OwnableInvalidOwner");
    });

    it("setTokenAllowed: onlyOwner, zero address, event", async () => {
      const { vault, alice, usdc } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        vault.write.setTokenAllowed([usdc.address, false], { account: alice.account }),
        vault,
        "OwnableUnauthorizedAccount",
      );
      await viem.assertions.revertWithCustomError(vault.write.setTokenAllowed([ZERO_ADDRESS, true]), vault, "ZeroAddress");
      await viem.assertions.emitWithArgs(vault.write.setTokenAllowed([usdc.address, false]), vault, "TokenAllowed", [
        usdc.address,
        false,
      ]);
      assert.equal(await vault.read.isTokenAllowed([usdc.address]), false);
    });

    it("pause / unpause: onlyOwner and blocks deposits", async () => {
      const { vault, alice, usdc } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(vault.write.pause({ account: alice.account }), vault, "OwnableUnauthorizedAccount");
      await vault.write.pause();
      await viem.assertions.revertWithCustomError(
        vault.write.deposit([usdc.address, 1n, REF], { account: alice.account }),
        vault,
        "EnforcedPause",
      );
      await viem.assertions.revertWithCustomError(
        vault.write.depositWithPermit([usdc.address, 1n, REF, 0n, 27, ZERO_HASH, ZERO_HASH], { account: alice.account }),
        vault,
        "EnforcedPause",
      );
      await viem.assertions.revertWithCustomError(vault.write.unpause({ account: alice.account }), vault, "OwnableUnauthorizedAccount");
      await vault.write.unpause();
      await vault.write.deposit([usdc.address, 1n, REF], { account: alice.account });
    });

    it("Ownable2Step ownership transfer", async () => {
      const { vault, owner, alice, bob } = await networkHelpers.loadFixture(deployFixture);
      await vault.write.transferOwnership([alice.account.address]);
      assert.equal((await vault.read.owner()).toLowerCase(), owner.account.address);
      await viem.assertions.revertWithCustomError(
        vault.write.acceptOwnership({ account: bob.account }),
        vault,
        "OwnableUnauthorizedAccount",
      );
      await vault.write.acceptOwnership({ account: alice.account });
      assert.equal((await vault.read.owner()).toLowerCase(), alice.account.address);
    });
  });

  describe("deposit", () => {
    it("credits accountRef and emits Deposited with received amount", async () => {
      const { vault, usdc, alice } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.emitWithArgs(
        vault.write.deposit([usdc.address, 25_000_000n, REF], { account: alice.account }),
        vault,
        "Deposited",
        [REF, usdc.address, alice.account.address, 25_000_000n],
      );
      assert.equal(await usdc.read.balanceOf([vault.address]), 25_000_000n);
    });

    it("anyone can deposit for any accountRef", async () => {
      const { vault, usdc, bob } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.emitWithArgs(
        vault.write.deposit([usdc.address, 1n, REF], { account: bob.account }),
        vault,
        "Deposited",
        [REF, usdc.address, bob.account.address, 1n],
      );
    });

    it("reverts: zero amount, zero accountRef, token not allowed, missing allowance", async () => {
      const { vault, usdc, alice, owner } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        vault.write.deposit([usdc.address, 0n, REF], { account: alice.account }),
        vault,
        "ZeroAmount",
      );
      await viem.assertions.revertWithCustomError(
        vault.write.deposit([usdc.address, 1n, ZERO_HASH], { account: alice.account }),
        vault,
        "InvalidAccountRef",
      );
      const other = await viem.deployContract("MockStable", ["Other", "OTH"]);
      await viem.assertions.revertWithCustomErrorWithArgs(
        vault.write.deposit([other.address, 1n, REF], { account: alice.account }),
        vault,
        "TokenNotAllowed",
        [other.address],
      );
      // owner never approved the vault
      await usdc.write.mint([owner.account.address, 10n]);
      await viem.assertions.revertWithCustomError(
        vault.write.deposit([usdc.address, 10n, REF]),
        usdc,
        "ERC20InsufficientAllowance",
      );
    });

    it("is fee-on-transfer safe (emits the received amount)", async () => {
      const { vault, alice } = await networkHelpers.loadFixture(deployFixture);
      const fee = await viem.deployContract("MockFeeOnTransferToken", [100n]); // 1%
      await vault.write.setTokenAllowed([fee.address, true]);
      await fee.write.mint([alice.account.address, 10_000n]);
      await fee.write.approve([vault.address, 10_000n], { account: alice.account });
      await viem.assertions.emitWithArgs(
        vault.write.deposit([fee.address, 10_000n, REF], { account: alice.account }),
        vault,
        "Deposited",
        [REF, fee.address, alice.account.address, 9_900n],
      );
      assert.equal(await fee.read.balanceOf([vault.address]), 9_900n);
    });

    it("reverts NothingReceived when the vault balance does not increase", async () => {
      const { vault, alice } = await networkHelpers.loadFixture(deployFixture);
      const fee = await viem.deployContract("MockFeeOnTransferToken", [10_000n]); // 100% fee
      await vault.write.setTokenAllowed([fee.address, true]);
      await fee.write.mint([alice.account.address, 100n]);
      await fee.write.approve([vault.address, 100n], { account: alice.account });
      await viem.assertions.revertWithCustomError(
        vault.write.deposit([fee.address, 100n, REF], { account: alice.account }),
        vault,
        "NothingReceived",
      );
    });
  });

  describe("depositWithPermit", () => {
    async function freshHolder() {
      const f = await networkHelpers.loadFixture(deployFixture);
      // `treasury` has no allowance set in the fixture
      await f.usdc.write.mint([f.treasury.account.address, 1_000_000n]);
      return f;
    }

    it("deposits using a valid permit", async () => {
      const { vault, usdc, treasury } = await freshHolder();
      const deadline = BigInt(await networkHelpers.time.latest()) + 600n;
      const { v, r, s } = await signPermit(treasury, usdc, "USD Coin", vault.address, 400_000n, deadline);
      await viem.assertions.emitWithArgs(
        vault.write.depositWithPermit([usdc.address, 400_000n, REF, deadline, Number(v), r, s], { account: treasury.account }),
        vault,
        "Deposited",
        [REF, usdc.address, treasury.account.address, 400_000n],
      );
      assert.equal(await usdc.read.allowance([treasury.account.address, vault.address]), 0n);
    });

    it("does not revert when the permit was front-run (allowance already sufficient)", async () => {
      const { vault, usdc, treasury, bob } = await freshHolder();
      const deadline = BigInt(await networkHelpers.time.latest()) + 600n;
      const { v, r, s } = await signPermit(treasury, usdc, "USD Coin", vault.address, 300_000n, deadline);
      // attacker submits the permit first
      await usdc.write.permit([treasury.account.address, vault.address, 300_000n, deadline, Number(v), r, s], {
        account: bob.account,
      });
      await viem.assertions.emitWithArgs(
        vault.write.depositWithPermit([usdc.address, 300_000n, REF, deadline, Number(v), r, s], { account: treasury.account }),
        vault,
        "Deposited",
        [REF, usdc.address, treasury.account.address, 300_000n],
      );
    });

    it("reverts PermitFailed when the permit is invalid and allowance is insufficient", async () => {
      const { vault, usdc, treasury, alice } = await freshHolder();
      const deadline = BigInt(await networkHelpers.time.latest()) + 600n;
      // signed by the wrong key
      const { v, r, s } = await signPermit(alice, usdc, "USD Coin", vault.address, 1_000n, deadline);
      await viem.assertions.revertWithCustomError(
        vault.write.depositWithPermit([usdc.address, 1_000n, REF, deadline, Number(v), r, s], { account: treasury.account }),
        vault,
        "PermitFailed",
      );
      // expired permit
      const past = BigInt(await networkHelpers.time.latest()) - 1n;
      const e = await signPermit(treasury, usdc, "USD Coin", vault.address, 1_000n, past);
      await viem.assertions.revertWithCustomError(
        vault.write.depositWithPermit([usdc.address, 1_000n, REF, past, Number(e.v), e.r, e.s], { account: treasury.account }),
        vault,
        "PermitFailed",
      );
    });

    it("works with tokens without permit if allowance exists; validates token/amount/ref", async () => {
      const { vault, alice, usdc } = await networkHelpers.loadFixture(deployFixture);
      const fee = await viem.deployContract("MockFeeOnTransferToken", [0n]);
      await vault.write.setTokenAllowed([fee.address, true]);
      await fee.write.mint([alice.account.address, 50n]);
      await fee.write.approve([vault.address, 50n], { account: alice.account });
      await viem.assertions.emitWithArgs(
        vault.write.depositWithPermit([fee.address, 50n, REF, 0n, 27, ZERO_HASH, ZERO_HASH], { account: alice.account }),
        vault,
        "Deposited",
        [REF, fee.address, alice.account.address, 50n],
      );
      await viem.assertions.revertWithCustomError(
        vault.write.depositWithPermit([usdc.address, 0n, REF, 0n, 27, ZERO_HASH, ZERO_HASH], { account: alice.account }),
        vault,
        "ZeroAmount",
      );
      await viem.assertions.revertWithCustomError(
        vault.write.depositWithPermit([usdc.address, 1n, ZERO_HASH, 0n, 27, ZERO_HASH, ZERO_HASH], { account: alice.account }),
        vault,
        "InvalidAccountRef",
      );
      const other = await viem.deployContract("MockStable", ["Other", "OTH"]);
      await other.write.mint([alice.account.address, 5n]);
      await other.write.approve([vault.address, 5n], { account: alice.account });
      await viem.assertions.revertWithCustomError(
        vault.write.depositWithPermit([other.address, 5n, REF, 0n, 27, ZERO_HASH, ZERO_HASH], { account: alice.account }),
        vault,
        "TokenNotAllowed",
      );
    });
  });

  describe("timelocked sweep", () => {
    it("queue -> execute after eta", async () => {
      const { vault, usdc, alice, treasury, publicClient } = await networkHelpers.loadFixture(deployFixture);
      await vault.write.deposit([usdc.address, 1_000n, REF], { account: alice.account });
      const { id, eta, hash } = await queue(vault, publicClient, usdc.address, treasury.account.address, 600n);
      assert.equal(eta, (await txTimestamp(publicClient, hash)) + ONE_HOUR);
      const stored = await vault.read.sweeps([id]);
      assert.deepEqual(
        stored.map((x: any) => (typeof x === "string" ? x.toLowerCase() : x)),
        [usdc.address.toLowerCase(), treasury.account.address.toLowerCase(), 600n, eta],
      );

      await viem.assertions.revertWithCustomErrorWithArgs(vault.write.executeSweep([id]), vault, "SweepNotReady", [id, eta]);
      await networkHelpers.time.increaseTo(eta - 1n);
      // next block timestamp == eta  -> executable
      await viem.assertions.emitWithArgs(vault.write.executeSweep([id]), vault, "SweepExecuted", [id]);
      assert.equal(await usdc.read.balanceOf([treasury.account.address]), 600n);
      assert.equal(await usdc.read.balanceOf([vault.address]), 400n);
      await viem.assertions.revertWithCustomError(vault.write.executeSweep([id]), vault, "SweepNotQueued");
    });

    it("SweepQueued event carries token/to/amount/eta", async () => {
      const { vault, usdc, treasury, publicClient } = await networkHelpers.loadFixture(deployFixture);
      const hash = await vault.write.queueSweep([usdc.address, treasury.account.address, 5n]);
      const args = await getEventArgs(publicClient, hash, vault.abi, "SweepQueued");
      assert.equal(args.token.toLowerCase(), usdc.address.toLowerCase());
      assert.equal(args.to.toLowerCase(), treasury.account.address);
      assert.equal(args.amount, 5n);
      assert.equal(args.eta, (await txTimestamp(publicClient, hash)) + ONE_HOUR);
    });

    it("cancel removes the sweep", async () => {
      const { vault, usdc, treasury, publicClient } = await networkHelpers.loadFixture(deployFixture);
      const { id } = await queue(vault, publicClient, usdc.address, treasury.account.address, 1n);
      await viem.assertions.emitWithArgs(vault.write.cancelSweep([id]), vault, "SweepCancelled", [id]);
      await networkHelpers.time.increase(ONE_HOUR * 2n);
      await viem.assertions.revertWithCustomError(vault.write.executeSweep([id]), vault, "SweepNotQueued");
      await viem.assertions.revertWithCustomError(vault.write.cancelSweep([id]), vault, "SweepNotQueued");
    });

    it("identical sweeps get distinct ids", async () => {
      const { vault, usdc, treasury, publicClient } = await networkHelpers.loadFixture(deployFixture);
      const a = await queue(vault, publicClient, usdc.address, treasury.account.address, 1n);
      const b = await queue(vault, publicClient, usdc.address, treasury.account.address, 1n);
      assert.notEqual(a.id, b.id);
    });

    it("reverts: onlyOwner, zero address, zero amount, unknown id, insufficient balance", async () => {
      const { vault, usdc, alice, treasury, publicClient } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        vault.write.queueSweep([usdc.address, treasury.account.address, 1n], { account: alice.account }),
        vault,
        "OwnableUnauthorizedAccount",
      );
      await viem.assertions.revertWithCustomError(vault.write.queueSweep([ZERO_ADDRESS, treasury.account.address, 1n]), vault, "ZeroAddress");
      await viem.assertions.revertWithCustomError(vault.write.queueSweep([usdc.address, ZERO_ADDRESS, 1n]), vault, "ZeroAddress");
      await viem.assertions.revertWithCustomError(vault.write.queueSweep([usdc.address, treasury.account.address, 0n]), vault, "ZeroAmount");
      await viem.assertions.revertWithCustomError(vault.write.executeSweep([ZERO_HASH]), vault, "SweepNotQueued");

      const { id } = await queue(vault, publicClient, usdc.address, treasury.account.address, 10n);
      await viem.assertions.revertWithCustomError(vault.write.executeSweep([id], { account: alice.account }), vault, "OwnableUnauthorizedAccount");
      await viem.assertions.revertWithCustomError(vault.write.cancelSweep([id], { account: alice.account }), vault, "OwnableUnauthorizedAccount");
      await networkHelpers.time.increase(ONE_HOUR);
      await viem.assertions.revertWithCustomError(vault.write.executeSweep([id]), usdc, "ERC20InsufficientBalance");
    });

    it("sweeps still work while paused", async () => {
      const { vault, usdc, alice, treasury, publicClient } = await networkHelpers.loadFixture(deployFixture);
      await vault.write.deposit([usdc.address, 100n, REF], { account: alice.account });
      await vault.write.pause();
      const { id } = await queue(vault, publicClient, usdc.address, treasury.account.address, 100n);
      await networkHelpers.time.increase(ONE_HOUR);
      await vault.write.executeSweep([id]);
      assert.equal(await usdc.read.balanceOf([vault.address]), 0n);
    });
  });

  describe("invariant: vault balance == sum(deposits) - sum(executed sweeps)", () => {
    it("holds across a randomized sequence of deposits, queued/cancelled/executed sweeps", async () => {
      const { vault, usdc, alice, bob, others, treasury, publicClient } = await networkHelpers.loadFixture(deployFixture);
      const rng = makeRng("DepositVault.invariant");
      const depositors = [alice, bob, ...others.slice(0, 3)];
      let deposits = 0n;
      let swept = 0n;
      let reserved = 0n; // amount in queued (not executed/cancelled) sweeps
      const queued: { id: `0x${string}`; amount: bigint; eta: bigint }[] = [];

      for (let step = 0; step < 60; step++) {
        const op = rng.int(0, 9);
        if (op <= 4) {
          const who = rng.pick(depositors);
          const amount = rng.big(1n, 5_000_000_000n);
          const ref = rng.bytes32();
          const hash = await vault.write.deposit([usdc.address, amount, ref], { account: who.account });
          const args = await getEventArgs(publicClient, hash, vault.abi, "Deposited");
          assert.equal(args.amount, amount);
          deposits += amount;
        } else if (op <= 6) {
          const free = deposits - swept - reserved;
          if (free > 0n) {
            const amount = rng.big(1n, free);
            const q = await queue(vault, publicClient, usdc.address, treasury.account.address, amount);
            queued.push({ id: q.id, amount, eta: q.eta });
            reserved += amount;
          }
        } else if (op === 7 && queued.length > 0) {
          const i = rng.int(0, queued.length - 1);
          const [q] = queued.splice(i, 1);
          await vault.write.cancelSweep([q.id]);
          reserved -= q.amount;
        } else if (op >= 8 && queued.length > 0) {
          const i = rng.int(0, queued.length - 1);
          const q = queued[i];
          const now = BigInt(await networkHelpers.time.latest());
          if (now + 1n < q.eta) {
            await viem.assertions.revertWithCustomError(vault.write.executeSweep([q.id]), vault, "SweepNotReady");
            await networkHelpers.time.increaseTo(q.eta);
          }
          await vault.write.executeSweep([q.id]);
          queued.splice(i, 1);
          reserved -= q.amount;
          swept += q.amount;
        }
        const bal = await usdc.read.balanceOf([vault.address]);
        assert.equal(bal, deposits - swept, `invariant broken at step ${step}`);
      }
      assert.equal(await usdc.read.balanceOf([treasury.account.address]), swept);
    });
  });
});
