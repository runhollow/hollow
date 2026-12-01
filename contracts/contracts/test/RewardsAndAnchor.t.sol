// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RewardsDistributor} from "../RewardsDistributor.sol";
import {ReceiptAnchor} from "../ReceiptAnchor.sol";
import {StakingTiers} from "../StakingTiers.sol";
import {HollowToken} from "../HollowToken.sol";
import {Hashes} from "@openzeppelin/contracts/utils/cryptography/Hashes.sol";

contract RewardsDistributorFuzzTest is Test {
    RewardsDistributor internal rd;

    function setUp() public {
        rd = new RewardsDistributor(address(this), address(this), 0);
    }

    function _leaf(uint64 epoch, address account, uint256 amount) internal pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(epoch, account, amount))));
    }

    /// Two-leaf tree: claims succeed once, never exceed the posted total.
    function testFuzz_claimOnceAndBounded(
        uint64 epoch,
        address a,
        address b,
        uint128 amtA,
        uint128 amtB,
        uint256 total
    ) public {
        vm.assume(a != b && amtA > 0 && amtB > 0);
        total = bound(total, 1, type(uint256).max);
        bytes32 la = _leaf(epoch, a, amtA);
        bytes32 lb = _leaf(epoch, b, amtB);
        bytes32 root = Hashes.commutativeKeccak256(la, lb);
        rd.postRoot(epoch, root, total);

        bytes32[] memory pa = new bytes32[](1);
        pa[0] = lb;
        bytes32[] memory pb = new bytes32[](1);
        pb[0] = la;

        uint256 claimed;
        if (amtA <= total) {
            rd.claim(epoch, a, amtA, pa);
            claimed += amtA;
            vm.expectRevert(abi.encodeWithSelector(RewardsDistributor.AlreadyClaimed.selector, epoch, a));
            rd.claim(epoch, a, amtA, pa);
        } else {
            vm.expectRevert();
            rd.claim(epoch, a, amtA, pa);
        }
        if (claimed + amtB <= total) {
            rd.claim(epoch, b, amtB, pb);
            claimed += amtB;
        } else {
            vm.expectRevert();
            rd.claim(epoch, b, amtB, pb);
        }
        (,, uint256 onchainClaimed,) = rd.epochs(epoch);
        assertEq(onchainClaimed, claimed);
        assertLe(onchainClaimed, total);
    }

    function testFuzz_wrongAmountRejected(uint64 epoch, address a, uint128 amt, uint128 other) public {
        vm.assume(amt > 0 && other > 0 && amt != other);
        bytes32 la = _leaf(epoch, a, amt);
        bytes32 filler = _leaf(epoch, address(0xdead), 1);
        rd.postRoot(epoch, Hashes.commutativeKeccak256(la, filler), type(uint256).max);
        bytes32[] memory p = new bytes32[](1);
        p[0] = filler;
        vm.expectRevert(RewardsDistributor.InvalidProof.selector);
        rd.claim(epoch, a, other, p);
    }
}

contract ReceiptAnchorFuzzTest is Test {
    ReceiptAnchor internal anchor;

    function setUp() public {
        anchor = new ReceiptAnchor(address(this), address(this));
    }

    /// Any sequence: an anchor succeeds iff epoch > latest; latest never decreases; roots immutable.
    function testFuzz_epochsStrictlyIncreasing(uint64[12] memory epochs) public {
        uint64 latest;
        for (uint256 i; i < epochs.length; ++i) {
            bytes32 root = keccak256(abi.encode(i, epochs[i]));
            if (epochs[i] > latest) {
                anchor.anchor(epochs[i], root, 1);
                latest = epochs[i];
                assertEq(anchor.rootOf(epochs[i]), root);
            } else {
                bytes32 prev = anchor.rootOf(epochs[i]);
                vm.expectRevert(abi.encodeWithSelector(ReceiptAnchor.EpochNotIncreasing.selector, epochs[i], latest));
                anchor.anchor(epochs[i], root, 1);
                assertEq(anchor.rootOf(epochs[i]), prev);
            }
            assertEq(anchor.latestEpoch(), latest);
        }
    }

    function testFuzz_verifyTwoLeaves(bytes32 x, bytes32 y, bytes32 z) public {
        vm.assume(z != x && z != y);
        anchor.anchor(1, Hashes.commutativeKeccak256(x, y), 2);
        bytes32[] memory p = new bytes32[](1);
        p[0] = y;
        assertTrue(anchor.verify(1, x, p));
        assertFalse(anchor.verify(2, x, p));
        assertFalse(anchor.verify(1, z, p));
    }
}

contract StakingTiersFuzzTest is Test {
    HollowToken internal token;
    StakingTiers internal staking;

    function setUp() public {
        token = new HollowToken("Hollow", "HOLLOW", 1e27, address(this));
        staking = new StakingTiers(address(this), token, 7 days);
        uint256[] memory th = new uint256[](3);
        th[0] = 10_000e18;
        th[1] = 100_000e18;
        th[2] = 1_000_000e18;
        uint16[] memory ds = new uint16[](3);
        ds[0] = 500;
        ds[1] = 1000;
        ds[2] = 2000;
        staking.setTiers(th, ds);
        token.approve(address(staking), type(uint256).max);
    }

    /// tier is monotonic in stake and the pending bucket never counts toward the tier.
    function testFuzz_tierMonotonicAndPendingExcluded(uint256 amount, uint256 unstake) public {
        amount = bound(amount, 1, 1e27);
        unstake = bound(unstake, 1, amount);
        staking.stake(amount);
        uint8 tierBefore = staking.tierOf(address(this));
        staking.requestUnstake(unstake);
        uint8 tierAfter = staking.tierOf(address(this));
        assertLe(tierAfter, tierBefore);
        assertEq(staking.stakedOf(address(this)), amount - unstake);
        assertEq(token.balanceOf(address(staking)), amount);

        vm.expectRevert();
        staking.withdraw();
        vm.warp(block.timestamp + 7 days);
        staking.withdraw();
        assertEq(token.balanceOf(address(staking)), amount - unstake);
        assertEq(staking.totalStaked(), amount - unstake);
    }

    function testFuzz_setTiersValidation(uint256 t0, uint256 t1, uint16 d0, uint16 d1) public {
        uint256[] memory th = new uint256[](2);
        th[0] = t0;
        th[1] = t1;
        uint16[] memory ds = new uint16[](2);
        ds[0] = d0;
        ds[1] = d1;
        bool valid = t0 > 0 && t1 > t0 && d0 <= 5000 && d1 <= 5000;
        if (!valid) vm.expectRevert();
        staking.setTiers(th, ds);
        if (valid) assertEq(staking.tierCount(), 2);
    }
}
