import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { parseUnits } from "viem";
import { expectRevertName, signPermit, ZERO_ADDRESS } from "./helpers.js";

const { viem, networkHelpers } = await network.create();
const SUPPLY = parseUnits("1000000000", 18);

async function deployFixture() {
  const [deployer, alice, bob] = await viem.getWalletClients();
  const token = await viem.deployContract("HollowToken", ["Hollow", "HOLLOW", SUPPLY, deployer.account.address]);
  const publicClient = await viem.getPublicClient();
  return { token, deployer, alice, bob, publicClient };
}

describe("HollowToken", () => {
  it("mints the fixed supply to the recipient", async () => {
    const { token, deployer } = await networkHelpers.loadFixture(deployFixture);
    assert.equal(await token.read.name(), "Hollow");
    assert.equal(await token.read.symbol(), "HOLLOW");
    assert.equal(await token.read.decimals(), 18);
    assert.equal(await token.read.totalSupply(), SUPPLY);
    assert.equal(await token.read.balanceOf([deployer.account.address]), SUPPLY);
  });

  it("has no mint / burn / owner functions", async () => {
    const { token } = await networkHelpers.loadFixture(deployFixture);
    const names = token.abi.filter((x: any) => x.type === "function").map((x: any) => x.name);
    for (const forbidden of ["mint", "burn", "owner", "pause", "blacklist"]) {
      assert.ok(!names.includes(forbidden), `unexpected function ${forbidden}`);
    }
  });

  it("reverts on zero recipient / zero supply / supply above ERC20Votes cap", async () => {
    const [deployer] = await viem.getWalletClients();
    await expectRevertName(viem.deployContract("HollowToken", ["Hollow", "HOLLOW", SUPPLY, ZERO_ADDRESS]), "HollowTokenZeroRecipient");
    await expectRevertName(viem.deployContract("HollowToken", ["Hollow", "HOLLOW", 0n, deployer.account.address]), "HollowTokenZeroSupply");
    await expectRevertName(
      viem.deployContract("HollowToken", ["Hollow", "HOLLOW", 2n ** 208n, deployer.account.address]),
      "ERC20ExceededSafeSupply",
    );
  });

  it("uses a timestamp clock (ERC-6372)", async () => {
    const { token } = await networkHelpers.loadFixture(deployFixture);
    assert.equal(await token.read.CLOCK_MODE(), "mode=timestamp");
    assert.equal(BigInt(await token.read.clock()), BigInt(await networkHelpers.time.latest()));
  });

  it("tracks votes by timestamp after delegation and transfers", async () => {
    const { token, deployer, alice } = await networkHelpers.loadFixture(deployFixture);
    await token.write.delegate([deployer.account.address]);
    const t0 = BigInt(await networkHelpers.time.latest());
    assert.equal(await token.read.getVotes([deployer.account.address]), SUPPLY);

    await token.write.delegate([alice.account.address], { account: alice.account });
    await networkHelpers.time.increase(100);
    await token.write.transfer([alice.account.address, 1000n]);
    const t1 = BigInt(await networkHelpers.time.latest());
    await networkHelpers.mine();

    assert.equal(await token.read.getVotes([alice.account.address]), 1000n);
    assert.equal(await token.read.getVotes([deployer.account.address]), SUPPLY - 1000n);
    assert.equal(await token.read.getPastVotes([deployer.account.address, t0]), SUPPLY);
    assert.equal(await token.read.getPastVotes([alice.account.address, t1 - 1n]), 0n);
    assert.equal(await token.read.getPastTotalSupply([t1]), SUPPLY);

    const future = BigInt(await networkHelpers.time.latest()) + 1000n;
    await viem.assertions.revertWithCustomError(
      token.read.getPastVotes([deployer.account.address, future]),
      token,
      "ERC5805FutureLookup",
    );
  });

  it("supports EIP-2612 permit (happy path, expired, wrong signer, replay)", async () => {
    const { token, deployer, alice, bob } = await networkHelpers.loadFixture(deployFixture);
    const deadline = BigInt(await networkHelpers.time.latest()) + 3600n;
    const { v, r, s } = await signPermit(deployer, token, "Hollow", alice.account.address, 500n, deadline);
    await token.write.permit([deployer.account.address, alice.account.address, 500n, deadline, Number(v), r, s], {
      account: bob.account,
    });
    assert.equal(await token.read.allowance([deployer.account.address, alice.account.address]), 500n);
    assert.equal(await token.read.nonces([deployer.account.address]), 1n);

    // replay
    await viem.assertions.revertWithCustomError(
      token.write.permit([deployer.account.address, alice.account.address, 500n, deadline, Number(v), r, s]),
      token,
      "ERC2612InvalidSigner",
    );

    // wrong signer (alice signs for deployer)
    const bad = await signPermit(alice, token, "Hollow", bob.account.address, 1n, deadline);
    await viem.assertions.revertWithCustomError(
      token.write.permit([deployer.account.address, bob.account.address, 1n, deadline, Number(bad.v), bad.r, bad.s]),
      token,
      "ERC2612InvalidSigner",
    );

    // expired
    const past = BigInt(await networkHelpers.time.latest()) - 1n;
    const exp = await signPermit(deployer, token, "Hollow", bob.account.address, 1n, past);
    await viem.assertions.revertWithCustomError(
      token.write.permit([deployer.account.address, bob.account.address, 1n, past, Number(exp.v), exp.r, exp.s]),
      token,
      "ERC2612ExpiredSignature",
    );
  });
});

describe("MockStable", () => {
  it("has 6 decimals, open mint and permit", async () => {
    const [deployer, alice] = await viem.getWalletClients();
    const usdc = await viem.deployContract("MockStable", ["USD Coin", "USDC"]);
    assert.equal(await usdc.read.decimals(), 6);
    await usdc.write.mint([alice.account.address, 123_000_000n], { account: alice.account });
    assert.equal(await usdc.read.balanceOf([alice.account.address]), 123_000_000n);
    const deadline = BigInt(await networkHelpers.time.latest()) + 60n;
    const { v, r, s } = await signPermit(alice, usdc, "USD Coin", deployer.account.address, 7n, deadline);
    await usdc.write.permit([alice.account.address, deployer.account.address, 7n, deadline, Number(v), r, s]);
    assert.equal(await usdc.read.allowance([alice.account.address, deployer.account.address]), 7n);
  });
});

