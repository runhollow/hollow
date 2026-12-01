// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {DepositVault} from "../DepositVault.sol";
import {MockStable} from "../mocks/MockStable.sol";
import {MockFeeOnTransferToken} from "../mocks/MockFeeOnTransferToken.sol";

/// @dev Drives random deposits / sweeps against the vault and keeps ghost accounting.
contract VaultHandler is Test {
    DepositVault public immutable vault;
    MockStable public immutable token;
    address public immutable treasury = address(0xBEEF);

    uint256 public ghostDeposits;
    uint256 public ghostExecutedSweeps;
    uint256 public ghostReserved;
    bytes32[] public queuedIds;
    mapping(bytes32 => uint256) public queuedAmount;

    constructor(DepositVault vault_, MockStable token_) {
        vault = vault_;
        token = token_;
    }

    function deposit(uint256 actorSeed, uint256 amount, bytes32 ref) external {
        amount = bound(amount, 1, 1e15);
        if (ref == bytes32(0)) ref = bytes32(uint256(1));
        address actor = address(uint160(bound(actorSeed, 1, 50)) + 0x1000);
        token.mint(actor, amount);
        vm.startPrank(actor);
        token.approve(address(vault), amount);
        vault.deposit(address(token), amount, ref);
        vm.stopPrank();
        ghostDeposits += amount;
    }

    function queueSweep(uint256 amount) external {
        uint256 free = ghostDeposits - ghostExecutedSweeps - ghostReserved;
        if (free == 0) return;
        amount = bound(amount, 1, free);
        // the handler is not the owner: the test contract (owner) transferred ownership to it
        bytes32 id = vault.queueSweep(address(token), treasury, amount);
        queuedIds.push(id);
        queuedAmount[id] = amount;
        ghostReserved += amount;
    }

    function executeSweep(uint256 idx) external {
        if (queuedIds.length == 0) return;
        idx = bound(idx, 0, queuedIds.length - 1);
        bytes32 id = queuedIds[idx];
        (,,, uint256 eta) = vault.sweeps(id);
        if (block.timestamp < eta) vm.warp(eta);
        vault.executeSweep(id);
        _remove(idx);
        ghostReserved -= queuedAmount[id];
        ghostExecutedSweeps += queuedAmount[id];
    }

    function cancelSweep(uint256 idx) external {
        if (queuedIds.length == 0) return;
        idx = bound(idx, 0, queuedIds.length - 1);
        bytes32 id = queuedIds[idx];
        vault.cancelSweep(id);
        _remove(idx);
        ghostReserved -= queuedAmount[id];
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 0, 2 hours));
    }

    function queuedCount() external view returns (uint256) {
        return queuedIds.length;
    }

    function _remove(uint256 idx) private {
        queuedIds[idx] = queuedIds[queuedIds.length - 1];
        queuedIds.pop();
    }
}

contract DepositVaultInvariantTest is Test {
    DepositVault internal vault;
    MockStable internal token;
    VaultHandler internal handler;

    function setUp() public {
        token = new MockStable("USD Coin", "USDC");
        vault = new DepositVault(address(this), 1 hours);
        vault.setTokenAllowed(address(token), true);
        handler = new VaultHandler(vault, token);
        vault.transferOwnership(address(handler));
        vm.prank(address(handler));
        vault.acceptOwnership();
        targetContract(address(handler));
    }

    /// vault token balance == sum(deposits) - sum(executed sweeps)
    function invariant_balanceEqualsDepositsMinusSweeps() public view {
        assertEq(token.balanceOf(address(vault)), handler.ghostDeposits() - handler.ghostExecutedSweeps());
        assertEq(token.balanceOf(handler.treasury()), handler.ghostExecutedSweeps());
    }

    /// queued sweeps never reserve more than the vault holds (handler-level bookkeeping sanity)
    function invariant_reservedWithinBalance() public view {
        assertLe(handler.ghostReserved(), token.balanceOf(address(vault)));
    }
}

contract DepositVaultFuzzTest is Test {
    DepositVault internal vault;
    MockStable internal token;
    address internal constant ALICE = address(0xA11CE);

    event Deposited(bytes32 indexed accountRef, address indexed token, address indexed from, uint256 amount);

    function setUp() public {
        token = new MockStable("USD Coin", "USDC");
        vault = new DepositVault(address(this), 1 hours);
        vault.setTokenAllowed(address(token), true);
    }

    function testFuzz_depositCreditsExactAmount(uint128 amount, bytes32 ref) public {
        vm.assume(amount > 0 && ref != bytes32(0));
        token.mint(ALICE, amount);
        vm.startPrank(ALICE);
        token.approve(address(vault), amount);
        vm.expectEmit(address(vault));
        emit Deposited(ref, address(token), ALICE, amount);
        vault.deposit(address(token), amount, ref);
        vm.stopPrank();
        assertEq(token.balanceOf(address(vault)), amount);
    }

    function testFuzz_feeOnTransferCreditsReceived(uint128 amount, uint16 feeBps) public {
        feeBps = uint16(bound(feeBps, 0, 9_999));
        vm.assume(amount > 0);
        MockFeeOnTransferToken fee = new MockFeeOnTransferToken(feeBps);
        vault.setTokenAllowed(address(fee), true);
        fee.mint(ALICE, amount);
        uint256 expected = amount - (uint256(amount) * feeBps) / 10_000;
        vm.startPrank(ALICE);
        fee.approve(address(vault), amount);
        if (expected == 0) {
            vm.expectRevert(DepositVault.NothingReceived.selector);
            vault.deposit(address(fee), amount, bytes32(uint256(1)));
        } else {
            vm.expectEmit(address(vault));
            emit Deposited(bytes32(uint256(1)), address(fee), ALICE, expected);
            vault.deposit(address(fee), amount, bytes32(uint256(1)));
            assertEq(fee.balanceOf(address(vault)), expected);
        }
        vm.stopPrank();
    }

    function testFuzz_sweepTimelock(uint256 delay, uint256 waitTime) public {
        delay = bound(delay, 1 hours, 365 days);
        waitTime = bound(waitTime, 0, 2 * 365 days);
        DepositVault v = new DepositVault(address(this), delay);
        token.mint(address(v), 100);
        bytes32 id = v.queueSweep(address(token), address(0xBEEF), 100);
        uint256 eta = block.timestamp + delay;
        vm.warp(block.timestamp + waitTime);
        if (block.timestamp < eta) {
            vm.expectRevert(abi.encodeWithSelector(DepositVault.SweepNotReady.selector, id, eta));
            v.executeSweep(id);
        } else {
            v.executeSweep(id);
            assertEq(token.balanceOf(address(0xBEEF)), 100);
        }
    }

    function testFuzz_rejectsShortDelay(uint256 delay) public {
        delay = bound(delay, 0, 1 hours - 1);
        vm.expectRevert(abi.encodeWithSelector(DepositVault.SweepDelayTooShort.selector, delay, 1 hours));
        new DepositVault(address(this), delay);
    }
}
