// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @title WithdrawalGateway
/// @notice Pays out user withdrawals authorised off-chain by the Hollow signer through EIP-712
///         vouchers. The gateway holds its own liquidity, topped up by the treasury.
/// @dev Anyone may relay a voucher; funds always go to `w.account`. Each voucher nonce is
///      single-use globally. Per-token daily limits (global and per account) bound the damage of
///      a compromised signer. A token whose global or per-account limit is 0 is disabled.
contract WithdrawalGateway is EIP712, Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice A signed withdrawal voucher.
    /// @param account Receiver of the funds (and the account being debited off-chain).
    /// @param token ERC-20 token to pay out.
    /// @param amount Amount to pay out.
    /// @param nonce Globally unique voucher nonce.
    /// @param deadline Last timestamp (inclusive) at which the voucher is valid.
    struct Withdrawal {
        address account;
        address token;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
    }

    /// @notice EIP-712 type hash of `Withdrawal`.
    bytes32 public constant WITHDRAWAL_TYPEHASH =
        keccak256("Withdrawal(address account,address token,uint256 amount,uint256 nonce,uint256 deadline)");

    /// @notice Address (EOA or ERC-1271 contract) whose signature authorises withdrawals.
    address public signer;

    /// @notice Whether a voucher nonce has been consumed.
    mapping(uint256 nonce => bool used) public usedNonce;

    /// @notice Max total paid out per token per UTC day (0 = token disabled).
    mapping(address token => uint256 limit) public globalDailyLimit;

    /// @notice Max paid out per account per token per UTC day (0 = token disabled).
    mapping(address token => uint256 limit) public accountDailyLimit;

    /// @notice Amount paid out per token per day (`day = timestamp / 1 days`).
    mapping(address token => mapping(uint256 day => uint256 amount)) public globalWithdrawnOnDay;

    /// @notice Amount paid out per token per account per day.
    mapping(address token => mapping(address account => mapping(uint256 day => uint256 amount))) public
        accountWithdrawnOnDay;

    /// @notice Emitted on every successful withdrawal.
    event Withdrawn(address indexed account, address indexed token, uint256 amount, uint256 indexed nonce);
    /// @notice Emitted when the voucher signer changes.
    event SignerUpdated(address indexed previousSigner, address indexed newSigner);
    /// @notice Emitted when daily limits for a token change.
    event LimitsUpdated(address indexed token, uint256 globalDailyLimit, uint256 accountDailyLimit);
    /// @notice Emitted when the owner rescues tokens.
    event Rescued(address indexed token, address indexed to, uint256 amount);

    /// @notice A required address is zero.
    error ZeroAddress();
    /// @notice Amount is zero.
    error ZeroAmount();
    /// @notice `block.timestamp > deadline`.
    error VoucherExpired(uint256 deadline);
    /// @notice The voucher nonce was already used.
    error NonceAlreadyUsed(uint256 nonce);
    /// @notice Signature does not match the current signer.
    error InvalidSignature();
    /// @notice Token limits are zero (token disabled).
    error TokenDisabled(address token);
    /// @notice Withdrawal would exceed the global daily limit for the token.
    error GlobalDailyLimitExceeded(address token, uint256 requested, uint256 remaining);
    /// @notice Withdrawal would exceed the per-account daily limit for the token.
    error AccountDailyLimitExceeded(address token, address account, uint256 requested, uint256 remaining);

    /// @param initialOwner Owner (treasury / multisig).
    /// @param signer_ Initial voucher signer.
    constructor(address initialOwner, address signer_) EIP712("Static Withdrawals", "1") Ownable(initialOwner) {
        if (signer_ == address(0)) revert ZeroAddress();
        signer = signer_;
        emit SignerUpdated(address(0), signer_);
    }

    /// @notice Executes a signed withdrawal voucher. Callable by anyone (relayers welcome).
    /// @param w The voucher.
    /// @param signature Signature of `hashWithdrawal(w)` by `signer` (ECDSA or ERC-1271).
    function withdraw(Withdrawal calldata w, bytes calldata signature) external whenNotPaused nonReentrant {
        if (block.timestamp > w.deadline) revert VoucherExpired(w.deadline);
        if (w.account == address(0)) revert ZeroAddress();
        if (w.amount == 0) revert ZeroAmount();
        if (usedNonce[w.nonce]) revert NonceAlreadyUsed(w.nonce);
        if (!SignatureChecker.isValidSignatureNow(signer, hashWithdrawal(w), signature)) {
            revert InvalidSignature();
        }

        uint256 gLimit = globalDailyLimit[w.token];
        uint256 aLimit = accountDailyLimit[w.token];
        if (gLimit == 0 || aLimit == 0) revert TokenDisabled(w.token);

        uint256 day = block.timestamp / 1 days;
        uint256 gUsed = globalWithdrawnOnDay[w.token][day];
        if (gUsed + w.amount > gLimit) {
            revert GlobalDailyLimitExceeded(w.token, w.amount, gLimit > gUsed ? gLimit - gUsed : 0);
        }
        uint256 aUsed = accountWithdrawnOnDay[w.token][w.account][day];
        if (aUsed + w.amount > aLimit) {
            revert AccountDailyLimitExceeded(w.token, w.account, w.amount, aLimit > aUsed ? aLimit - aUsed : 0);
        }

        usedNonce[w.nonce] = true;
        globalWithdrawnOnDay[w.token][day] = gUsed + w.amount;
        accountWithdrawnOnDay[w.token][w.account][day] = aUsed + w.amount;

        IERC20(w.token).safeTransfer(w.account, w.amount);
        emit Withdrawn(w.account, w.token, w.amount, w.nonce);
    }

    /// @notice EIP-712 digest of a voucher under this contract's domain (signers sign this).
    function hashWithdrawal(Withdrawal calldata w) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(WITHDRAWAL_TYPEHASH, w.account, w.token, w.amount, w.nonce, w.deadline))
        );
    }

    /// @notice Current UTC day index used for limits.
    function currentDay() external view returns (uint256) {
        return block.timestamp / 1 days;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice Sets the voucher signer.
    function setSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert ZeroAddress();
        emit SignerUpdated(signer, newSigner);
        signer = newSigner;
    }

    /// @notice Sets daily limits for `token`. Setting either to 0 disables the token.
    function setLimits(address token, uint256 globalLimit, uint256 perAccountLimit) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        globalDailyLimit[token] = globalLimit;
        accountDailyLimit[token] = perAccountLimit;
        emit LimitsUpdated(token, globalLimit, perAccountLimit);
    }

    /// @notice Pauses withdrawals.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Unpauses withdrawals.
    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Moves gateway liquidity out (e.g. back to the treasury).
    function rescue(address token, address to, uint256 amount) external onlyOwner nonReentrant {
        if (token == address(0) || to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        IERC20(token).safeTransfer(to, amount);
        emit Rescued(token, to, amount);
    }
}
