import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { parseUnits } from "viem";
import { expectRevertName, getEventArgs, makeRng, ONE_DAY, txTimestamp, ZERO_ADDRESS } from "./helpers.js";

const { viem, networkHelpers } = await network.create();
const E = (n: string) => parseUnits(n, 18);
const COOLDOWN = 7n * ONE_DAY;
const THRESHOLDS = [E("10000"), E("100000"), E("1000000")];
const DISCOUNTS = [500, 1000, 2000];

async function deployFixture() {
  const [owner, alice, bob] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const token = await viem.deployContract("HollowToken", ["Hollow", "HOLLOW", E("1000000000"), owner.account.address]);
  const staking = await viem.deployContract("StakingTiers", [owner.account.address, token.address, COOLDOWN]);
  await staking.write.setTiers([THRESHOLDS, DISCOUNTS]);
  for (const w of [alice, bob]) {
    await token.write.transfer([w.account.address, E("5000000")]);
    await token.write.approve([staking.address, 2n ** 256n - 1n], { account: w.account });
  }
  return { token, staking, owner, alice, bob, publicClient };
}

function refTier(staked: bigint, thresholds: bigint[]): number {
  let t = 0;
  thresholds.forEach((th, i) => {
    if (staked >= th) t = i + 1;
  });
  return t;
}

describe("StakingTiers", () => {
  describe("constructor & config", () => {
    it("rejects zero token and cooldown > 30 days", async () => {
      const [owner] = await viem.getWalletClients();
      const token = await viem.deployContract("MockStable", ["X", "X"]);
      await expectRevertName(viem.deployContract("StakingTiers", [owner.account.address, ZERO_ADDRESS, 0n]), "ZeroAddress");
      await expectRevertName(
        viem.deployContract("StakingTiers", [owner.account.address, token.address, 30n * ONE_DAY + 1n]),
        "CooldownTooLong",
      );
      const s = await viem.deployContract("StakingTiers", [owner.account.address, token.address, 30n * ONE_DAY]);
      assert.equal(await s.read.cooldown(), 30n * ONE_DAY);
    });

    it("setTiers stores the table and emits TiersUpdated", async () => {
      const { staking } = await networkHelpers.loadFixture(deployFixture);
      const [th, ds] = await staking.read.getTiers();
      assert.deepEqual([...th], THRESHOLDS);
      assert.deepEqual([...ds], DISCOUNTS);
      assert.equal(await staking.read.tierCount(), 3n);
      await viem.assertions.emitWithArgs(staking.write.setTiers([[1n, 2n], [0, 5000]]), staking, "TiersUpdated", [
        [1n, 2n],
        [0, 5000],
      ]);
      await staking.write.setTiers([[], []]);
      assert.equal(await staking.read.tierCount(), 0n);
    });

    it("setTiers validation", async () => {
      const { staking, alice } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        staking.write.setTiers([[1n], [1]], { account: alice.account }),
        staking,
        "OwnableUnauthorizedAccount",
      );
      await viem.assertions.revertWithCustomError(staking.write.setTiers([[1n, 2n], [1]]), staking, "LengthMismatch");
      const nine = Array.from({ length: 9 }, (_, i) => BigInt(i + 1));
      await viem.assertions.revertWithCustomErrorWithArgs(
        staking.write.setTiers([nine, nine.map(() => 1)]),
        staking,
        "TooManyTiers",
        [9n],
      );
      const eight = nine.slice(0, 8);
      await staking.write.setTiers([eight, eight.map(() => 1)]);
      await viem.assertions.revertWithCustomErrorWithArgs(staking.write.setTiers([[5n, 5n], [1, 2]]), staking, "InvalidThreshold", [1n]);
      await viem.assertions.revertWithCustomErrorWithArgs(staking.write.setTiers([[5n, 4n], [1, 2]]), staking, "InvalidThreshold", [1n]);
      await viem.assertions.revertWithCustomErrorWithArgs(staking.write.setTiers([[0n, 4n], [1, 2]]), staking, "InvalidThreshold", [0n]);
      await viem.assertions.revertWithCustomErrorWithArgs(
        staking.write.setTiers([[1n, 2n], [5000, 5001]]),
        staking,
        "DiscountTooHigh",
        [1n, 5001],
      );
    });

    it("setCooldown: onlyOwner, max 30 days, event", async () => {
      const { staking, alice } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(
        staking.write.setCooldown([1n], { account: alice.account }),
        staking,
        "OwnableUnauthorizedAccount",
      );
      await viem.assertions.revertWithCustomError(staking.write.setCooldown([30n * ONE_DAY + 1n]), staking, "CooldownTooLong");
      await viem.assertions.emitWithArgs(staking.write.setCooldown([ONE_DAY]), staking, "CooldownUpdated", [ONE_DAY]);
      assert.equal(await staking.read.cooldown(), ONE_DAY);
    });
  });

  describe("stake / tiers", () => {
    it("stake emits Staked with running total and updates tier/discount", async () => {
      const { staking, alice, token } = await networkHelpers.loadFixture(deployFixture);
      assert.equal(await staking.read.tierOf([alice.account.address]), 0);
      assert.equal(await staking.read.discountBpsOf([alice.account.address]), 0);
      await viem.assertions.emitWithArgs(staking.write.stake([E("9999")], { account: alice.account }), staking, "Staked", [
        alice.account.address,
        E("9999"),
        E("9999"),
      ]);
      assert.equal(await staking.read.tierOf([alice.account.address]), 0);
      await viem.assertions.emitWithArgs(staking.write.stake([E("1")], { account: alice.account }), staking, "Staked", [
        alice.account.address,
        E("1"),
        E("10000"),
      ]);
      assert.equal(await staking.read.tierOf([alice.account.address]), 1);
      assert.equal(await staking.read.discountBpsOf([alice.account.address]), 500);
      await staking.write.stake([E("90000")], { account: alice.account });
      assert.equal(await staking.read.tierOf([alice.account.address]), 2);
      assert.equal(await staking.read.discountBpsOf([alice.account.address]), 1000);
      await staking.write.stake([E("900000")], { account: alice.account });
      assert.equal(await staking.read.tierOf([alice.account.address]), 3);
      assert.equal(await staking.read.discountBpsOf([alice.account.address]), 2000);
      assert.equal(await staking.read.stakedOf([alice.account.address]), E("1000000"));
      assert.equal(await staking.read.totalStaked(), E("1000000"));
      assert.equal(await token.read.balanceOf([staking.address]), E("1000000"));
    });

    it("stake reverts on zero amount and missing allowance", async () => {
      const { staking, alice, owner, token } = await networkHelpers.loadFixture(deployFixture);
      await viem.assertions.revertWithCustomError(staking.write.stake([0n], { account: alice.account }), staking, "ZeroAmount");
      await viem.assertions.revertWithCustomError(staking.write.stake([1n], { account: owner.account }), token, "ERC20InsufficientAllowance");
    });
  });

  describe("unstake", () => {
    it("requestUnstake moves to pending (tier drops immediately), withdraw after cooldown", async () => {
      const { staking, alice, token, publicClient } = await networkHelpers.loadFixture(deployFixture);
      await staking.write.stake([E("150000")], { account: alice.account });
      assert.equal(await staking.read.tierOf([alice.account.address]), 2);

      const hash = await staking.write.requestUnstake([E("60000")], { account: alice.account });
      const ts = await txTimestamp(publicClient, hash);
      const args = await getEventArgs(publicClient, hash, staking.abi, "UnstakeRequested");
      assert.equal(args.account.toLowerCase(), alice.account.address);
      assert.equal(args.amount, E("60000"));
      assert.equal(args.unlockAt, ts + COOLDOWN);

      assert.equal(await staking.read.stakedOf([alice.account.address]), E("90000"));
      assert.equal(await staking.read.tierOf([alice.account.address]), 1);
      assert.equal(await staking.read.totalStaked(), E("90000"));
      const [pAmount, pUnlock] = await staking.read.pendingUnstake([alice.account.address]);
      assert.equal(pAmount, E("60000"));
      assert.equal(pUnlock, ts + COOLDOWN);

      await viem.assertions.revertWithCustomErrorWithArgs(
        staking.write.withdraw({ account: alice.account }),
        staking,
        "StillLocked",
        [ts + COOLDOWN],
      );
      await networkHelpers.time.increaseTo(ts + COOLDOWN - 1n);
      const before = await token.read.balanceOf([alice.account.address]);
      await viem.assertions.emitWithArgs(staking.write.withdraw({ account: alice.account }), staking, "Unstaked", [
        alice.account.address,
        E("60000"),
      ]);
      assert.equal(await token.read.balanceOf([alice.account.address]), before + E("60000"));
      await viem.assertions.revertWithCustomError(staking.write.withdraw({ account: alice.account }), staking, "NothingPending");
    });

    it("a second request adds to the bucket and restarts the timer", async () => {
      const { staking, alice, publicClient } = await networkHelpers.loadFixture(deployFixture);
      await staking.write.stake([E("100")], { account: alice.account });
      await staking.write.requestUnstake([E("10")], { account: alice.account });
      await networkHelpers.time.increase(COOLDOWN - 10n);
      const hash = await staking.write.requestUnstake([E("5")], { account: alice.account });
      const ts = await txTimestamp(publicClient, hash);
      const [amt, unlockAt] = await staking.read.pendingUnstake([alice.account.address]);
      assert.equal(amt, E("15"));
      assert.equal(unlockAt, ts + COOLDOWN);
      await networkHelpers.time.increase(20n);
      await viem.assertions.revertWithCustomError(staking.write.withdraw({ account: alice.account }), staking, "StillLocked");
    });

    it("requestUnstake reverts: zero amount, insufficient stake; zero cooldown allows instant withdraw", async () => {
      const { staking, alice } = await networkHelpers.loadFixture(deployFixture);
      await staking.write.stake([E("1")], { account: alice.account });
      await viem.assertions.revertWithCustomError(staking.write.requestUnstake([0n], { account: alice.account }), staking, "ZeroAmount");
      await viem.assertions.revertWithCustomErrorWithArgs(
        staking.write.requestUnstake([E("2")], { account: alice.account }),
        staking,
        "InsufficientStake",
        [E("2"), E("1")],
      );
      await staking.write.setCooldown([0n]);
      await staking.write.requestUnstake([E("1")], { account: alice.account });
      await staking.write.withdraw({ account: alice.account });
      assert.equal(await staking.read.stakedOf([alice.account.address]), 0n);
    });
  });

  describe("randomized", () => {
    it("tierOf matches a reference implementation for random tables and stakes; accounting holds", async () => {
      const { staking, alice, bob, token } = await networkHelpers.loadFixture(deployFixture);
      const rng = makeRng("StakingTiers.random");
      const users = [alice, bob];
      const staked = new Map<string, bigint>([
        [alice.account.address, 0n],
        [bob.account.address, 0n],
      ]);
      let pendingTotal = 0n;
      for (let round = 0; round < 12; round++) {
        const n = rng.int(0, 8);
        const th: bigint[] = [];
        let cur = 0n;
        for (let i = 0; i < n; i++) {
          cur += rng.big(1n, E("200000"));
          th.push(cur);
        }
        const ds = th.map(() => rng.int(0, 5000));
        await staking.write.setTiers([th, ds]);
        for (let k = 0; k < 4; k++) {
          const u = rng.pick(users);
          const addr = u.account.address;
          if (rng.next() < 0.6) {
            const amt = rng.big(1n, E("100000"));
            await staking.write.stake([amt], { account: u.account });
            staked.set(addr, staked.get(addr)! + amt);
          } else if (staked.get(addr)! > 0n) {
            const amt = rng.big(1n, staked.get(addr)!);
            await staking.write.requestUnstake([amt], { account: u.account });
            staked.set(addr, staked.get(addr)! - amt);
            pendingTotal += amt;
          }
          const s = staked.get(addr)!;
          const expectedTier = refTier(s, th);
          assert.equal(await staking.read.stakedOf([addr]), s);
          assert.equal(await staking.read.tierOf([addr]), expectedTier);
          assert.equal(await staking.read.discountBpsOf([addr]), expectedTier === 0 ? 0 : ds[expectedTier - 1]);
        }
        const total = staked.get(alice.account.address)! + staked.get(bob.account.address)!;
        assert.equal(await staking.read.totalStaked(), total);
        assert.equal(await token.read.balanceOf([staking.address]), total + pendingTotal);
      }
    });
  });
});
