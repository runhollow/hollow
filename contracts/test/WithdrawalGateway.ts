import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { hashTypedData, keccak256, toBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { expectRevertName, makeRng, ONE_DAY, ZERO_ADDRESS } from "./helpers.js";

const { viem, networkHelpers } = await network.create();

// Deterministic test keys (NOT real keys).
const SIGNER_PK = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as const;
const OTHER_PK = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as const;
const signerAccount = privateKeyToAccount(SIGNER_PK);
const otherAccount = privateKeyToAccount(OTHER_PK);

const types = {
  Withdrawal: [
    { name: "account", type: "address" },
    { name: "token", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

type Voucher = { account: Hex; token: Hex; amount: bigint; nonce: bigint; deadline: bigint };

const GLOBAL_LIMIT = 1_000_000_000n; // 1,000 USDC
const ACCOUNT_LIMIT = 200_000_000n; // 200 USDC

async function deployFixture() {
  const [owner, alice, bob, relayer] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();
  const usdc = await viem.deployContract("MockStable", ["USD Coin", "USDC"]);
  const gateway = await viem.deployContract("WithdrawalGateway", [owner.account.address, signerAccount.address]);
  await gateway.write.setLimits([usdc.address, GLOBAL_LIMIT, ACCOUNT_LIMIT]);
  await usdc.write.mint([gateway.address, 10_000_000_000n]);
  const chainId = await publicClient.getChainId();
  return { usdc, gateway, owner, alice, bob, relayer, publicClient, chainId };
}

function domainFor(chainId: number, verifyingContract: Hex) {
  return { name: "Static Withdrawals", version: "1", chainId, verifyingContract } as const;
}

async function sign(
  w: Voucher,
  opts: { chainId: number; verifyingContract: Hex; signer?: typeof signerAccount; name?: string; version?: string },
) {
  const signer = opts.signer ?? signerAccount;
  return signer.signTypedData({
    domain: {
      name: opts.name ?? "Static Withdrawals",
      version: opts.version ?? "1",
      chainId: opts.chainId,
      verifyingContract: opts.verifyingContract,
    },
    types,
    primaryType: "Withdrawal",
    message: w,
  });
}

async function voucher(account: Hex, token: Hex, amount: bigint, nonce: bigint, ttl = 3600n): Promise<Voucher> {
  const now = BigInt(await networkHelpers.time.latest());
  return { account, token, amount, nonce, deadline: now + ttl };
}

describe("WithdrawalGateway", () => {
  describe("EIP-712", () => {
    it("domain is 'Static Withdrawals' v1 and hashWithdrawal matches viem hashTypedData", async () => {
      const { gateway, usdc, alice, chainId } = await networkHelpers.loadFixture(deployFixture);
      const [, name, version, cid, vc] = await gateway.read.eip712Domain();
      assert.equal(name, "Static Withdrawals");
      assert.equal(version, "1");
      assert.equal(Number(cid), chainId);
      assert.equal(vc.toLowerCase(), gateway.address.toLowerCase());
      const w = await voucher(alice.account.address, usdc.address, 5n, 1n);
      const expected = hashTypedData({ domain: domainFor(chainId, gateway.address), types, primaryType: "Withdrawal", message: w });
      assert.equal(await gateway.read.hashWithdrawal([w]), expected);
      assert.equal(
        await gateway.read.WITHDRAWAL_TYPEHASH(),
        keccak256(toBytes("Withdrawal(address account,address token,uint256 amount,uint256 nonce,uint256 deadline)")),
      );
    });
  });

  describe("withdraw", () => {
    it("relayer submits, funds go to w.account, emits Withdrawn, marks nonce", async () => {
      const { gateway, usdc, alice, relayer, chainId } = await networkHelpers.loadFixture(deployFixture);
      const w = await voucher(alice.account.address, usdc.address, 50_000_000n, 42n);
      const sig = await sign(w, { chainId, verifyingContract: gateway.address });
      await viem.assertions.emitWithArgs(
        gateway.write.withdraw([w, sig], { account: relayer.account }),
        gateway,
        "Withdrawn",
        [alice.account.address, usdc.address, 50_000_000n, 42n],
      );
      assert.equal(await usdc.read.balanceOf([alice.account.address]), 50_000_000n);
      assert.equal(await usdc.read.balanceOf([relayer.account.address]), 0n);
      assert.equal(await gateway.read.usedNonce([42n]), true);
      const day = await gateway.read.currentDay();
      assert.equal(await gateway.read.globalWithdrawnOnDay([usdc.address, day]), 50_000_000n);
      assert.equal(await gateway.read.accountWithdrawnOnDay([usdc.address, alice.account.address, day]), 50_000_000n);
    });

    it("accepts a voucher exactly at its deadline", async () => {
      const { gateway, usdc, alice, chainId } = await networkHelpers.loadFixture(deployFixture);
      const w = await voucher(alice.account.address, usdc.address, 1n, 7n, 100n);
      const sig = await sign(w, { chainId, verifyingContract: gateway.address });
      await networkHelpers.time.setNextBlockTimestamp(w.deadline);
      await gateway.write.withdraw([w, sig]);
      assert.equal(await gateway.read.usedNonce([7n]), true);
    });

    it("supports ERC-1271 smart-contract signers", async () => {
      const { gateway, usdc, alice, chainId } = await networkHelpers.loadFixture(deployFixture);
      const wallet = await viem.deployContract("MockERC1271Wallet", [otherAccount.address]);
      await gateway.write.setSigner([wallet.address]);
      const w = await voucher(alice.account.address, usdc.address, 3n, 9n);
      const sig = await sign(w, { chainId, verifyingContract: gateway.address, signer: otherAccount });
      await gateway.write.withdraw([w, sig]);
      assert.equal(await usdc.read.balanceOf([alice.account.address]), 3n);
      // a signature by the 1271 wallet's non-owner is rejected
      const w2 = await voucher(alice.account.address, usdc.address, 3n, 10n);
      const bad = await sign(w2, { chainId, verifyingContract: gateway.address, signer: signerAccount });
      await viem.assertions.revertWithCustomError(gateway.write.withdraw([w2, bad]), gateway, "InvalidSignature");
    });

    describe("replay / forgery protection", () => {
      it("same nonce cannot be used twice (even with a fresh, different voucher)", async () => {
        const { gateway, usdc, alice, bob, chainId } = await networkHelpers.loadFixture(deployFixture);
        const w = await voucher(alice.account.address, usdc.address, 10n, 1n);
        const sig = await sign(w, { chainId, verifyingContract: gateway.address });
        await gateway.write.withdraw([w, sig]);
        await viem.assertions.revertWithCustomErrorWithArgs(gateway.write.withdraw([w, sig]), gateway, "NonceAlreadyUsed", [1n]);
        const w2 = await voucher(bob.account.address, usdc.address, 99n, 1n);
        const sig2 = await sign(w2, { chainId, verifyingContract: gateway.address });
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([w2, sig2]), gateway, "NonceAlreadyUsed");
      });

      it("signature for another chainId / contract / domain name / version is rejected", async () => {
        const { gateway, usdc, alice, chainId, owner } = await networkHelpers.loadFixture(deployFixture);
        const w = await voucher(alice.account.address, usdc.address, 10n, 2n);
        const variants = [
          await sign(w, { chainId: 1, verifyingContract: gateway.address }),
          await sign(w, { chainId: chainId + 1, verifyingContract: gateway.address }),
          await sign(w, { chainId, verifyingContract: owner.account.address }),
          await sign(w, { chainId, verifyingContract: gateway.address, name: "Hollow Withdrawal" }),
          await sign(w, { chainId, verifyingContract: gateway.address, version: "2" }),
        ];
        for (const sig of variants) {
          await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, sig]), gateway, "InvalidSignature");
        }
        // a second gateway on the same chain does not accept vouchers of the first
        const gateway2 = await viem.deployContract("WithdrawalGateway", [owner.account.address, signerAccount.address]);
        await gateway2.write.setLimits([usdc.address, GLOBAL_LIMIT, ACCOUNT_LIMIT]);
        await usdc.write.mint([gateway2.address, 1000n]);
        const sigForG1 = await sign(w, { chainId, verifyingContract: gateway.address });
        await viem.assertions.revertWithCustomError(gateway2.write.withdraw([w, sigForG1]), gateway2, "InvalidSignature");
      });

      it("expired voucher is rejected", async () => {
        const { gateway, usdc, alice, chainId } = await networkHelpers.loadFixture(deployFixture);
        const w = await voucher(alice.account.address, usdc.address, 10n, 3n, 60n);
        const sig = await sign(w, { chainId, verifyingContract: gateway.address });
        await networkHelpers.time.increaseTo(w.deadline + 1n);
        await viem.assertions.revertWithCustomErrorWithArgs(gateway.write.withdraw([w, sig]), gateway, "VoucherExpired", [
          w.deadline,
        ]);
      });

      it("wrong signer, tampered fields and malformed signatures are rejected", async () => {
        const { gateway, usdc, alice, bob, chainId } = await networkHelpers.loadFixture(deployFixture);
        const w = await voucher(alice.account.address, usdc.address, 10n, 4n);
        const good = await sign(w, { chainId, verifyingContract: gateway.address });
        const wrongSigner = await sign(w, { chainId, verifyingContract: gateway.address, signer: otherAccount });
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, wrongSigner]), gateway, "InvalidSignature");

        const other = await viem.deployContract("MockStable", ["Other", "OTH"]);
        const tampered: Voucher[] = [
          { ...w, amount: w.amount + 1n },
          { ...w, account: bob.account.address },
          { ...w, token: other.address },
          { ...w, nonce: w.nonce + 1n },
          { ...w, deadline: w.deadline + 1n },
        ];
        for (const t of tampered) {
          await viem.assertions.revertWithCustomError(gateway.write.withdraw([t, good]), gateway, "InvalidSignature");
        }
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, "0x1234"]), gateway, "InvalidSignature");
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, "0x"]), gateway, "InvalidSignature");
        // flipping a byte of r
        const flipped = (good.slice(0, 10) + (good[10] === "0" ? "1" : "0") + good.slice(11)) as Hex;
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, flipped]), gateway, "InvalidSignature");
        // the untampered one still works afterwards
        await gateway.write.withdraw([w, good]);
      });

      it("rotating the signer invalidates outstanding vouchers of the old signer", async () => {
        const { gateway, usdc, alice, chainId } = await networkHelpers.loadFixture(deployFixture);
        const w = await voucher(alice.account.address, usdc.address, 10n, 5n);
        const sig = await sign(w, { chainId, verifyingContract: gateway.address });
        await viem.assertions.emitWithArgs(gateway.write.setSigner([otherAccount.address]), gateway, "SignerUpdated", [
          signerAccount.address,
          otherAccount.address,
        ]);
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, sig]), gateway, "InvalidSignature");
      });
    });

    it("reverts: zero account, zero amount, paused, insufficient liquidity", async () => {
      const { gateway, usdc, alice, chainId } = await networkHelpers.loadFixture(deployFixture);
      const w0 = await voucher(ZERO_ADDRESS, usdc.address, 10n, 11n);
      await viem.assertions.revertWithCustomError(
        gateway.write.withdraw([w0, await sign(w0, { chainId, verifyingContract: gateway.address })]),
        gateway,
        "ZeroAddress",
      );
      const wz = await voucher(alice.account.address, usdc.address, 0n, 12n);
      await viem.assertions.revertWithCustomError(
        gateway.write.withdraw([wz, await sign(wz, { chainId, verifyingContract: gateway.address })]),
        gateway,
        "ZeroAmount",
      );
      const w = await voucher(alice.account.address, usdc.address, 10n, 13n);
      const sig = await sign(w, { chainId, verifyingContract: gateway.address });
      await gateway.write.pause();
      await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, sig]), gateway, "EnforcedPause");
      await gateway.write.unpause();

      // drain liquidity, then a valid voucher fails at transfer
      const bal = await usdc.read.balanceOf([gateway.address]);
      await gateway.write.rescue([usdc.address, alice.account.address, bal]);
      await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, sig]), usdc, "ERC20InsufficientBalance");
      assert.equal(await gateway.read.usedNonce([13n]), false);
    });

    it("daily limits: disabled token, global and per-account limits, reset next day", async () => {
      const { gateway, usdc, alice, bob, chainId } = await networkHelpers.loadFixture(deployFixture);
      const s = (w: Voucher) => sign(w, { chainId, verifyingContract: gateway.address });

      // token with no limits = disabled
      const other = await viem.deployContract("MockStable", ["Other", "OTH"]);
      await other.write.mint([gateway.address, 1000n]);
      const wo = await voucher(alice.account.address, other.address, 1n, 100n);
      await viem.assertions.revertWithCustomErrorWithArgs(gateway.write.withdraw([wo, await s(wo)]), gateway, "TokenDisabled", [
        other.address,
      ]);
      // only one limit zero -> still disabled
      await gateway.write.setLimits([other.address, 1000n, 0n]);
      await viem.assertions.revertWithCustomError(gateway.write.withdraw([wo, await s(wo)]), gateway, "TokenDisabled");
      await gateway.write.setLimits([other.address, 0n, 1000n]);
      await viem.assertions.revertWithCustomError(gateway.write.withdraw([wo, await s(wo)]), gateway, "TokenDisabled");

      // align to the start of a fresh day to avoid crossing midnight mid-test
      const now = BigInt(await networkHelpers.time.latest());
      await networkHelpers.time.increaseTo((now / ONE_DAY + 1n) * ONE_DAY + 10n);

      // per-account limit
      const a1 = await voucher(alice.account.address, usdc.address, ACCOUNT_LIMIT, 101n);
      await gateway.write.withdraw([a1, await s(a1)]);
      const a2 = await voucher(alice.account.address, usdc.address, 1n, 102n);
      await viem.assertions.revertWithCustomErrorWithArgs(gateway.write.withdraw([a2, await s(a2)]), gateway, "AccountDailyLimitExceeded", [
        usdc.address,
        alice.account.address,
        1n,
        0n,
      ]);

      // global limit: 4 more accounts x 200 = 1000 total
      const wallets = await viem.getWalletClients();
      let nonce = 200n;
      for (const wlt of wallets.slice(4, 8)) {
        const v = await voucher(wlt.account.address, usdc.address, ACCOUNT_LIMIT, nonce++);
        await gateway.write.withdraw([v, await s(v)]);
      }
      const b1 = await voucher(bob.account.address, usdc.address, 1n, nonce++);
      await viem.assertions.revertWithCustomErrorWithArgs(gateway.write.withdraw([b1, await s(b1)]), gateway, "GlobalDailyLimitExceeded", [
        usdc.address,
        1n,
        0n,
      ]);

      // next day: limits reset (deadline long enough)
      await networkHelpers.time.increase(ONE_DAY);
      const b2 = await voucher(bob.account.address, usdc.address, 1n, nonce++);
      await gateway.write.withdraw([b2, await s(b2)]);
      const a3 = await voucher(alice.account.address, usdc.address, ACCOUNT_LIMIT, nonce++);
      await gateway.write.withdraw([a3, await s(a3)]);
    });
  });

  describe("admin", () => {
    it("constructor rejects zero signer / zero owner", async () => {
      const [owner] = await viem.getWalletClients();
      await expectRevertName(viem.deployContract("WithdrawalGateway", [owner.account.address, ZERO_ADDRESS]), "ZeroAddress");
      await expectRevertName(viem.deployContract("WithdrawalGateway", [ZERO_ADDRESS, signerAccount.address]), "OwnableInvalidOwner");
    });

    it("setSigner / setLimits / pause / unpause / rescue are onlyOwner and validate input", async () => {
      const { gateway, usdc, alice } = await networkHelpers.loadFixture(deployFixture);
      const as = { account: alice.account };
      for (const p of [
        gateway.write.setSigner([alice.account.address], as),
        gateway.write.setLimits([usdc.address, 1n, 1n], as),
        gateway.write.pause(as),
        gateway.write.unpause(as),
        gateway.write.rescue([usdc.address, alice.account.address, 1n], as),
      ]) {
        await viem.assertions.revertWithCustomError(p, gateway, "OwnableUnauthorizedAccount");
      }
      await viem.assertions.revertWithCustomError(gateway.write.setSigner([ZERO_ADDRESS]), gateway, "ZeroAddress");
      await viem.assertions.revertWithCustomError(gateway.write.setLimits([ZERO_ADDRESS, 1n, 1n]), gateway, "ZeroAddress");
      await viem.assertions.revertWithCustomError(gateway.write.rescue([ZERO_ADDRESS, alice.account.address, 1n]), gateway, "ZeroAddress");
      await viem.assertions.revertWithCustomError(gateway.write.rescue([usdc.address, ZERO_ADDRESS, 1n]), gateway, "ZeroAddress");
      await viem.assertions.revertWithCustomError(gateway.write.rescue([usdc.address, alice.account.address, 0n]), gateway, "ZeroAmount");

      await viem.assertions.emitWithArgs(gateway.write.setLimits([usdc.address, 5n, 2n]), gateway, "LimitsUpdated", [usdc.address, 5n, 2n]);
      assert.equal(await gateway.read.globalDailyLimit([usdc.address]), 5n);
      assert.equal(await gateway.read.accountDailyLimit([usdc.address]), 2n);
      await viem.assertions.emitWithArgs(
        gateway.write.rescue([usdc.address, alice.account.address, 7n]),
        gateway,
        "Rescued",
        [usdc.address, alice.account.address, 7n],
      );
      assert.equal(await usdc.read.balanceOf([alice.account.address]), 7n);
    });
  });

  describe("randomized", () => {
    it("random vouchers succeed exactly once; random tampering always fails", async () => {
      const { gateway, usdc, chainId } = await networkHelpers.loadFixture(deployFixture);
      await gateway.write.setLimits([usdc.address, 2n ** 255n, 2n ** 255n]);
      const rng = makeRng("WithdrawalGateway.random");
      const wallets = await viem.getWalletClients();
      const usedNonces = new Set<bigint>();
      let paid = 0n;
      const start = await usdc.read.balanceOf([gateway.address]);
      for (let i = 0; i < 25; i++) {
        let nonce = rng.big(0n, 2n ** 256n - 1n);
        while (usedNonces.has(nonce)) nonce = rng.big(0n, 2n ** 256n - 1n);
        const acct = rng.pick(wallets).account.address;
        const amount = rng.big(1n, 100_000_000n);
        const w = await voucher(acct, usdc.address, amount, nonce, rng.big(1n, 10n ** 6n));
        const sig = await sign(w, { chainId, verifyingContract: gateway.address });

        // random tamper
        const field = rng.int(0, 4);
        const t: Voucher = { ...w };
        if (field === 0) t.amount = w.amount + rng.big(1n, 1000n);
        if (field === 1) t.account = rng.pick(wallets.filter((x) => x.account.address !== acct)).account.address;
        if (field === 2) t.nonce = w.nonce ^ (1n << BigInt(rng.int(0, 255)));
        if (field === 3) t.deadline = w.deadline + rng.big(1n, 1000n);
        if (field === 4) t.token = gateway.address;
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([t, sig]), gateway, "InvalidSignature");

        await gateway.write.withdraw([w, sig]);
        usedNonces.add(nonce);
        paid += amount;
        await viem.assertions.revertWithCustomError(gateway.write.withdraw([w, sig]), gateway, "NonceAlreadyUsed");
      }
      assert.equal(await usdc.read.balanceOf([gateway.address]), start - paid);
    });
  });
});
