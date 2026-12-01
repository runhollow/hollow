import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { keccak256, parseEther, toHex } from "viem";
import { expectRevertName, ONE_DAY, txTimestamp, ZERO_ADDRESS, ZERO_HASH } from "./helpers.js";

const { viem, networkHelpers } = await network.create();
const MIN_STAKE = parseEther("0.1");
const EXIT_DELAY = 7n * ONE_DAY;
const PID = keccak256(toHex("provider:llama-sealed-1"));
const M1 = keccak256(toHex("measurement-1"));
const M2 = keccak256(toHex("measurement-2"));
const ENDPOINT = "https://tee-1.provider.example/v1";

async function deployFixture() {
  const [owner, operator, alice, treasury] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const reg = await viem.deployContract("ProviderRegistry", [owner.account.address, MIN_STAKE, EXIT_DELAY]);
  return { reg, owner, operator, alice, treasury, publicClient };
}

async function registeredFixture() {
  const f = await deployFixture();
  await f.reg.write.register([PID, M1, ENDPOINT], { account: f.operator.account, value: MIN_STAKE });
  return f;
}

async function gasCost(publicClient: any, hash: `0x${string}`): Promise<bigint> {
  const r = await publicClient.waitForTransactionReceipt({ hash });
  return (r.gasUsed as bigint) * (r.effectiveGasPrice as bigint);
}

describe("ProviderRegistry", () => {
  it("constructor validation and config setters", async () => {
    const [owner, other] = await viem.getWalletClients();
    await expectRevertName(
      viem.deployContract("ProviderRegistry", [owner.account.address, MIN_STAKE, 90n * ONE_DAY + 1n]),
      "ExitDelayTooLong",
    );
    const { reg } = await networkHelpers.loadFixture(deployFixture);
    assert.equal(await reg.read.minStake(), MIN_STAKE);
    assert.equal(await reg.read.exitDelay(), EXIT_DELAY);
    await viem.assertions.revertWithCustomError(reg.write.setMinStake([1n], { account: other.account }), reg, "OwnableUnauthorizedAccount");
    await viem.assertions.revertWithCustomError(reg.write.setExitDelay([1n], { account: other.account }), reg, "OwnableUnauthorizedAccount");
    await viem.assertions.revertWithCustomError(reg.write.setExitDelay([90n * ONE_DAY + 1n]), reg, "ExitDelayTooLong");
    await viem.assertions.emitWithArgs(reg.write.setMinStake([1n]), reg, "MinStakeUpdated", [1n]);
    await viem.assertions.emitWithArgs(reg.write.setExitDelay([ONE_DAY]), reg, "ExitDelayUpdated", [ONE_DAY]);
  });

  describe("register", () => {
    it("stores an inactive provider and emits ProviderRegistered", async () => {
      const { reg, operator, publicClient } = await networkHelpers.loadFixture(deployFixture);
      const stake = MIN_STAKE + 1n;
      await viem.assertions.emitWithArgs(
        reg.write.register([PID, M1, ENDPOINT], { account: operator.account, value: stake }),
        reg,
        "ProviderRegistered",
        [PID, operator.account.address, M1, ENDPOINT, stake],
      );
      const p = await reg.read.getProvider([PID]);
      assert.equal(p.operator.toLowerCase(), operator.account.address);
      assert.equal(p.measurement, M1);
      assert.equal(p.endpoint, ENDPOINT);
      assert.equal(p.stake, stake);
      assert.equal(p.active, false);
      assert.equal(p.exited, false);
      assert.equal(p.deactivatedAt, 0n);
      assert.ok(p.registeredAt > 0n);
      assert.equal(await reg.read.isActive([PID]), false);
      assert.equal(await publicClient.getBalance({ address: reg.address }), stake);
    });

    it("reverts: insufficient stake, zero id, zero measurement, bad endpoint, duplicate id", async () => {
      const { reg, operator, alice } = await networkHelpers.loadFixture(deployFixture);
      const as = { account: operator.account, value: MIN_STAKE };
      await viem.assertions.revertWithCustomErrorWithArgs(
        reg.write.register([PID, M1, ENDPOINT], { account: operator.account, value: MIN_STAKE - 1n }),
        reg,
        "InsufficientStake",
        [MIN_STAKE - 1n, MIN_STAKE],
      );
      await viem.assertions.revertWithCustomError(reg.write.register([ZERO_HASH, M1, ENDPOINT], as), reg, "ZeroValue");
      await viem.assertions.revertWithCustomError(reg.write.register([PID, ZERO_HASH, ENDPOINT], as), reg, "ZeroValue");
      await viem.assertions.revertWithCustomError(reg.write.register([PID, M1, ""], as), reg, "InvalidEndpoint");
      await viem.assertions.revertWithCustomError(reg.write.register([PID, M1, "x".repeat(513)], as), reg, "InvalidEndpoint");
      await reg.write.register([PID, M1, "x".repeat(512)], as);
      await viem.assertions.revertWithCustomErrorWithArgs(
        reg.write.register([PID, M2, ENDPOINT], { account: alice.account, value: MIN_STAKE }),
        reg,
        "ProviderExists",
        [PID],
      );
    });
  });

  describe("approve / deactivate / updateMeasurement / addStake", () => {
    it("approve activates; onlyOwner; not found; already active", async () => {
      const { reg, operator } = await networkHelpers.loadFixture(registeredFixture);
      await viem.assertions.revertWithCustomError(reg.write.approve([PID], { account: operator.account }), reg, "OwnableUnauthorizedAccount");
      await viem.assertions.revertWithCustomErrorWithArgs(reg.write.approve([M2]), reg, "ProviderNotFound", [M2]);
      await viem.assertions.emitWithArgs(reg.write.approve([PID]), reg, "ProviderApproved", [PID]);
      assert.equal(await reg.read.isActive([PID]), true);
      await viem.assertions.revertWithCustomErrorWithArgs(reg.write.approve([PID]), reg, "AlreadyActive", [PID]);
    });

    it("updateMeasurement: only operator, non-zero, deactivates until re-approval", async () => {
      const { reg, operator, alice } = await networkHelpers.loadFixture(registeredFixture);
      await reg.write.approve([PID]);
      await viem.assertions.revertWithCustomErrorWithArgs(
        reg.write.updateMeasurement([PID, M2], { account: alice.account }),
        reg,
        "NotOperator",
        [PID, alice.account.address],
      );
      await viem.assertions.revertWithCustomError(reg.write.updateMeasurement([PID, ZERO_HASH], { account: operator.account }), reg, "ZeroValue");
      await viem.assertions.revertWithCustomError(reg.write.updateMeasurement([M2, M2], { account: operator.account }), reg, "ProviderNotFound");
      await viem.assertions.emitWithArgs(
        reg.write.updateMeasurement([PID, M2], { account: operator.account }),
        reg,
        "MeasurementUpdated",
        [PID, M1, M2],
      );
      const p = await reg.read.getProvider([PID]);
      assert.equal(p.measurement, M2);
      assert.equal(p.active, false);
      await reg.write.approve([PID]);
      assert.equal(await reg.read.isActive([PID]), true);
    });

    it("deactivate: onlyOwner, sets deactivatedAt, cannot repeat; approve clears it", async () => {
      const { reg, operator, owner, publicClient } = await networkHelpers.loadFixture(registeredFixture);
      await reg.write.approve([PID]);
      await viem.assertions.revertWithCustomError(reg.write.deactivate([PID], { account: operator.account }), reg, "OwnableUnauthorizedAccount");
      await viem.assertions.revertWithCustomError(reg.write.deactivate([M2]), reg, "ProviderNotFound");
      const hash = await reg.write.deactivate([PID]);
      await viem.assertions.emitWithArgs(Promise.resolve(hash), reg, "ProviderDeactivated", [PID, owner.account.address]);
      const p = await reg.read.getProvider([PID]);
      assert.equal(p.active, false);
      assert.equal(p.deactivatedAt, await txTimestamp(publicClient, hash));
      await viem.assertions.revertWithCustomErrorWithArgs(reg.write.deactivate([PID]), reg, "AlreadyDeactivated", [PID]);
      await reg.write.approve([PID]);
      assert.equal((await reg.read.getProvider([PID])).deactivatedAt, 0n);
    });

    it("addStake: only operator, non-zero; approve requires stake >= minStake", async () => {
      const { reg, operator, alice, treasury } = await networkHelpers.loadFixture(registeredFixture);
      await reg.write.slash([PID, 1n, treasury.account.address]);
      await viem.assertions.revertWithCustomErrorWithArgs(reg.write.approve([PID]), reg, "InsufficientStake", [MIN_STAKE - 1n, MIN_STAKE]);
      await viem.assertions.revertWithCustomError(reg.write.addStake([PID], { account: alice.account, value: 1n }), reg, "NotOperator");
      await viem.assertions.revertWithCustomError(reg.write.addStake([PID], { account: operator.account, value: 0n }), reg, "ZeroValue");
      await viem.assertions.emitWithArgs(
        reg.write.addStake([PID], { account: operator.account, value: 1n }),
        reg,
        "StakeAdded",
        [PID, 1n, MIN_STAKE],
      );
      await reg.write.approve([PID]);
    });
  });

  describe("slash", () => {
    it("transfers slashed ETH to `to`; onlyOwner; validation", async () => {
      const { reg, operator, treasury } = await networkHelpers.loadFixture(registeredFixture);
      const amt = MIN_STAKE / 4n;
      await viem.assertions.revertWithCustomError(
        reg.write.slash([PID, amt, treasury.account.address], { account: operator.account }),
        reg,
        "OwnableUnauthorizedAccount",
      );
      await viem.assertions.revertWithCustomError(reg.write.slash([PID, amt, ZERO_ADDRESS]), reg, "ZeroAddress");
      await viem.assertions.revertWithCustomError(reg.write.slash([PID, 0n, treasury.account.address]), reg, "ZeroValue");
      await viem.assertions.revertWithCustomError(reg.write.slash([M2, 1n, treasury.account.address]), reg, "ProviderNotFound");
      await viem.assertions.revertWithCustomErrorWithArgs(
        reg.write.slash([PID, MIN_STAKE + 1n, treasury.account.address]),
        reg,
        "SlashExceedsStake",
        [MIN_STAKE + 1n, MIN_STAKE],
      );
      await viem.assertions.balancesHaveChanged(reg.write.slash([PID, amt, treasury.account.address]), [
        { address: treasury.account.address, amount: amt },
        { address: reg.address, amount: -amt },
      ]);
      await viem.assertions.emitWithArgs(reg.write.slash([PID, amt, treasury.account.address]), reg, "Slashed", [
        PID,
        amt,
        treasury.account.address,
      ]);
      assert.equal((await reg.read.getProvider([PID])).stake, MIN_STAKE - 2n * amt);
    });
  });

  describe("exit", () => {
    it("owner-deactivated provider exits after exitDelay and recovers remaining stake", async () => {
      const { reg, operator, treasury, alice, publicClient } = await networkHelpers.loadFixture(registeredFixture);
      await reg.write.approve([PID]);
      await viem.assertions.revertWithCustomErrorWithArgs(reg.write.exit([PID], { account: operator.account }), reg, "NotDeactivated", [PID]);
      const dHash = await reg.write.deactivate([PID]);
      const dAt = await txTimestamp(publicClient, dHash);
      await reg.write.slash([PID, MIN_STAKE / 2n, treasury.account.address]);
      await viem.assertions.revertWithCustomErrorWithArgs(reg.write.exit([PID], { account: operator.account }), reg, "ExitNotReady", [
        PID,
        dAt + EXIT_DELAY,
      ]);
      await viem.assertions.revertWithCustomError(reg.write.exit([PID], { account: alice.account }), reg, "NotOperator");
      await networkHelpers.time.increaseTo(dAt + EXIT_DELAY - 1n);

      const before = await publicClient.getBalance({ address: operator.account.address });
      const hash = await reg.write.exit([PID], { account: operator.account });
      const after = await publicClient.getBalance({ address: operator.account.address });
      assert.equal(after - before + (await gasCost(publicClient, hash)), MIN_STAKE / 2n);
      await viem.assertions.emitWithArgs(Promise.resolve(hash), reg, "ProviderExited", [PID, operator.account.address, MIN_STAKE / 2n]);

      const p = await reg.read.getProvider([PID]);
      assert.equal(p.exited, true);
      assert.equal(p.stake, 0n);
      assert.equal(await publicClient.getBalance({ address: reg.address }), 0n);

      // exited record is frozen and id can't be reused
      for (const pr of [
        reg.write.exit([PID], { account: operator.account }),
        reg.write.updateMeasurement([PID, M2], { account: operator.account }),
        reg.write.addStake([PID], { account: operator.account, value: 1n }),
        reg.write.requestExit([PID], { account: operator.account }),
        reg.write.approve([PID]),
        reg.write.deactivate([PID]),
        reg.write.slash([PID, 1n, treasury.account.address]),
      ]) {
        await viem.assertions.revertWithCustomErrorWithArgs(pr, reg, "ProviderHasExited", [PID]);
      }
      await viem.assertions.revertWithCustomError(
        reg.write.register([PID, M1, ENDPOINT], { account: alice.account, value: MIN_STAKE }),
        reg,
        "ProviderExists",
      );
    });

    it("operator can requestExit (never-approved provider) and exit after the delay", async () => {
      const { reg, operator, alice, publicClient } = await networkHelpers.loadFixture(registeredFixture);
      await viem.assertions.revertWithCustomError(reg.write.requestExit([PID], { account: alice.account }), reg, "NotOperator");
      const hash = await reg.write.requestExit([PID], { account: operator.account });
      await viem.assertions.emitWithArgs(Promise.resolve(hash), reg, "ProviderDeactivated", [PID, operator.account.address]);
      await viem.assertions.revertWithCustomError(reg.write.requestExit([PID], { account: operator.account }), reg, "AlreadyDeactivated");
      const t = await txTimestamp(publicClient, hash);
      await networkHelpers.time.increaseTo(t + EXIT_DELAY - 1n);
      await reg.write.exit([PID], { account: operator.account });
      assert.equal((await reg.read.getProvider([PID])).exited, true);
    });

    it("exit with zero remaining stake (fully slashed) succeeds without transfer", async () => {
      const { reg, operator, treasury } = await networkHelpers.loadFixture(registeredFixture);
      await reg.write.deactivate([PID]);
      await reg.write.slash([PID, MIN_STAKE, treasury.account.address]);
      await networkHelpers.time.increase(EXIT_DELAY);
      await viem.assertions.emitWithArgs(reg.write.exit([PID], { account: operator.account }), reg, "ProviderExited", [
        PID,
        operator.account.address,
        0n,
      ]);
    });
  });

  it("getProvider returns a zeroed struct for unknown ids", async () => {
    const { reg } = await networkHelpers.loadFixture(deployFixture);
    const p = await reg.read.getProvider([M2]);
    assert.equal(p.operator, ZERO_ADDRESS);
    assert.equal(p.stake, 0n);
  });
});
