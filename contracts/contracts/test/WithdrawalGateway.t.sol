// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {WithdrawalGateway} from "../WithdrawalGateway.sol";
import {MockStable} from "../mocks/MockStable.sol";

contract WithdrawalGatewayFuzzTest is Test {
    WithdrawalGateway internal gateway;
    MockStable internal token;
    uint256 internal signerPk = 0xA11CE5;
    address internal signer;

    function setUp() public {
        signer = vm.addr(signerPk);
        token = new MockStable("USD Coin", "USDC");
        gateway = new WithdrawalGateway(address(this), signer);
        gateway.setLimits(address(token), type(uint256).max, type(uint256).max);
        token.mint(address(gateway), type(uint128).max);
        vm.warp(1_700_000_000);
    }

    function _sign(uint256 pk, WithdrawalGateway.Withdrawal memory w) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, gateway.hashWithdrawal(w));
        return abi.encodePacked(r, s, v);
    }

    function _voucher(address account, uint256 amount, uint256 nonce) internal view returns (WithdrawalGateway.Withdrawal memory) {
        return WithdrawalGateway.Withdrawal({
            account: account,
            token: address(token),
            amount: amount,
            nonce: nonce,
            deadline: block.timestamp + 1 hours
        });
    }

    function testFuzz_voucherCannotBeReplayed(address account, uint96 amount, uint256 nonce, address relayer) public {
        vm.assume(account != address(0) && account != address(gateway) && amount > 0);
        WithdrawalGateway.Withdrawal memory w = _voucher(account, amount, nonce);
        bytes memory sig = _sign(signerPk, w);
        uint256 before = token.balanceOf(account);
        vm.prank(relayer);
        gateway.withdraw(w, sig);
        assertEq(token.balanceOf(account), before + amount);
        assertTrue(gateway.usedNonce(nonce));
        vm.expectRevert(abi.encodeWithSelector(WithdrawalGateway.NonceAlreadyUsed.selector, nonce));
        gateway.withdraw(w, sig);
    }

    function testFuzz_tamperedAmountRejected(address account, uint96 amount, uint96 otherAmount, uint256 nonce) public {
        vm.assume(account != address(0) && amount > 0 && otherAmount > 0 && otherAmount != amount);
        WithdrawalGateway.Withdrawal memory w = _voucher(account, amount, nonce);
        bytes memory sig = _sign(signerPk, w);
        w.amount = otherAmount;
        vm.expectRevert(WithdrawalGateway.InvalidSignature.selector);
        gateway.withdraw(w, sig);
    }

    function testFuzz_wrongSignerRejected(uint256 pk, uint96 amount, uint256 nonce) public {
        pk = bound(pk, 1, 115792089237316195423570985008687907852837564279074904382605163141518161494336);
        vm.assume(pk != signerPk && amount > 0);
        WithdrawalGateway.Withdrawal memory w = _voucher(address(0xCAFE), amount, nonce);
        bytes memory sig = _sign(pk, w);
        vm.expectRevert(WithdrawalGateway.InvalidSignature.selector);
        gateway.withdraw(w, sig);
    }

    function testFuzz_otherChainIdRejected(uint64 chainId, uint96 amount, uint256 nonce) public {
        vm.assume(chainId != block.chainid && amount > 0);
        WithdrawalGateway.Withdrawal memory w = _voucher(address(0xCAFE), amount, nonce);
        bytes memory sig = _sign(signerPk, w); // signed for the current chain
        vm.chainId(chainId); // replay on another chain
        vm.expectRevert(WithdrawalGateway.InvalidSignature.selector);
        gateway.withdraw(w, sig);
    }

    function testFuzz_expiredRejected(uint96 amount, uint256 nonce, uint256 lateBy) public {
        vm.assume(amount > 0);
        lateBy = bound(lateBy, 1, 3650 days);
        WithdrawalGateway.Withdrawal memory w = _voucher(address(0xCAFE), amount, nonce);
        bytes memory sig = _sign(signerPk, w);
        vm.warp(w.deadline + lateBy);
        vm.expectRevert(abi.encodeWithSelector(WithdrawalGateway.VoucherExpired.selector, w.deadline));
        gateway.withdraw(w, sig);
    }

    function testFuzz_accountDailyLimit(uint128 limit, uint128 first, uint128 second) public {
        vm.assume(limit > 0 && first > 0 && second > 0);
        gateway.setLimits(address(token), type(uint256).max, limit);
        address acct = address(0xCAFE);
        WithdrawalGateway.Withdrawal memory w1 = _voucher(acct, first, 1);
        WithdrawalGateway.Withdrawal memory w2 = _voucher(acct, second, 2);
        bytes memory s1 = _sign(signerPk, w1);
        bytes memory s2 = _sign(signerPk, w2);
        if (first > limit) {
            vm.expectRevert();
            gateway.withdraw(w1, s1);
            return;
        }
        gateway.withdraw(w1, s1);
        if (uint256(first) + second > limit) {
            vm.expectRevert(
                abi.encodeWithSelector(
                    WithdrawalGateway.AccountDailyLimitExceeded.selector, address(token), acct, second, limit - first
                )
            );
            gateway.withdraw(w2, s2);
        } else {
            gateway.withdraw(w2, s2);
        }
        assertLe(gateway.accountWithdrawnOnDay(address(token), acct, block.timestamp / 1 days), limit);
    }
}
