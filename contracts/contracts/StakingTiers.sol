// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title StakingTiers
/// @notice Users stake HollowToken to reach discount tiers on Hollow inference pricing.
/// @dev Unstaking is two-step: `requestUnstake` moves tokens into a single pending bucket
///      (it stops counting toward the tier immediately) and `withdraw` releases the bucket after
///      the cooldown. A new request adds to the bucket and restarts its timer.
///      The staking token is expected to be a plain ERC-20 without transfer fees (HollowToken).
contract StakingTiers is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Tokens waiting for the cooldown to elapse.
    struct PendingUnstake {
        uint256 amount;
        uint64 unlockAt;
    }

    /// @notice Maximum number of tiers.
    uint256 public constant MAX_TIERS = 8;
    /// @notice Maximum discount per tier (50%).
    uint16 public constant MAX_DISCOUNT_BPS = 5000;
    /// @notice Maximum cooldown.
    uint64 public constant MAX_COOLDOWN = 30 days;

    /// @notice Token being staked (HollowToken).
    IERC20 public immutable stakingToken;

    /// @notice Unstake cooldown in seconds.
    uint64 public cooldown;

    /// @notice Sum of all active stakes (excludes pending unstakes).
    uint256 public totalStaked;

    mapping(address account => uint256 amount) private _staked;

    /// @notice Pending unstake bucket per account.
    mapping(address account => PendingUnstake pending) public pendingUnstake;

    uint256[] private _thresholds;
    uint16[] private _discountBps;

    /// @notice Emitted on stake. `total` is the account's active stake afterwards.
    event Staked(address indexed account, uint256 amount, uint256 total);
    /// @notice Emitted when `amount` is moved into the pending bucket.
    event UnstakeRequested(address indexed account, uint256 amount, uint256 unlockAt);
    /// @notice Emitted when the pending bucket is withdrawn.
    event Unstaked(address indexed account, uint256 amount);
    /// @notice Emitted when the tier table changes.
    event TiersUpdated(uint256[] thresholds, uint16[] discountBps);
    /// @notice Emitted when the cooldown changes.
    event CooldownUpdated(uint64 cooldown);

    /// @notice Amount is zero.
    error ZeroAmount();
    /// @notice A required address is zero.
    error ZeroAddress();
    /// @notice Requested unstake exceeds the active stake.
    error InsufficientStake(uint256 requested, uint256 available);
    /// @notice No pending unstake.
    error NothingPending();
    /// @notice Pending unstake is still locked.
    error StillLocked(uint64 unlockAt);
    /// @notice Threshold and discount arrays differ in length.
    error LengthMismatch();
    /// @notice More than `MAX_TIERS` tiers.
    error TooManyTiers(uint256 count);
    /// @notice Thresholds are not strictly ascending (or the first threshold is zero).
    error InvalidThreshold(uint256 index);
    /// @notice A discount exceeds `MAX_DISCOUNT_BPS`.
    error DiscountTooHigh(uint256 index, uint16 discountBps);
    /// @notice Cooldown exceeds `MAX_COOLDOWN`.
    error CooldownTooLong(uint64 cooldown);

    /// @param initialOwner Owner.
    /// @param token Token to stake (HollowToken).
    /// @param cooldown_ Initial unstake cooldown (<= 30 days).
    constructor(address initialOwner, IERC20 token, uint64 cooldown_) Ownable(initialOwner) {
        if (address(token) == address(0)) revert ZeroAddress();
        if (cooldown_ > MAX_COOLDOWN) revert CooldownTooLong(cooldown_);
        stakingToken = token;
        cooldown = cooldown_;
        emit CooldownUpdated(cooldown_);
    }

    // ---------------------------------------------------------------------
    // User actions
    // ---------------------------------------------------------------------

    /// @notice Stakes `amount` tokens (requires prior approval).
    function stake(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 total = _staked[msg.sender] + amount;
        _staked[msg.sender] = total;
        totalStaked += amount;
        stakingToken.safeTransferFrom(msg.sender, address(this), amount);
        emit Staked(msg.sender, amount, total);
    }

    /// @notice Moves `amount` of active stake into the pending bucket; restarts the cooldown.
    function requestUnstake(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 current = _staked[msg.sender];
        if (amount > current) revert InsufficientStake(amount, current);
        unchecked {
            _staked[msg.sender] = current - amount;
            totalStaked -= amount;
        }
        PendingUnstake storage p = pendingUnstake[msg.sender];
        p.amount += amount;
        uint64 unlockAt = uint64(block.timestamp) + cooldown;
        p.unlockAt = unlockAt;
        emit UnstakeRequested(msg.sender, amount, unlockAt);
    }

    /// @notice Withdraws the whole pending bucket once unlocked.
    function withdraw() external nonReentrant {
        PendingUnstake memory p = pendingUnstake[msg.sender];
        if (p.amount == 0) revert NothingPending();
        if (block.timestamp < p.unlockAt) revert StillLocked(p.unlockAt);
        delete pendingUnstake[msg.sender];
        stakingToken.safeTransfer(msg.sender, p.amount);
        emit Unstaked(msg.sender, p.amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Active stake of `account` (excludes pending unstakes).
    function stakedOf(address account) external view returns (uint256) {
        return _staked[account];
    }

    /// @notice Tier of `account`: 0 = none, 1..n = index into the tier table + 1.
    function tierOf(address account) public view returns (uint8) {
        uint256 s = _staked[account];
        uint256 n = _thresholds.length;
        for (uint256 i = n; i > 0; --i) {
            if (s >= _thresholds[i - 1]) return uint8(i);
        }
        return 0;
    }

    /// @notice Discount in basis points for `account` (0 when no tier).
    function discountBpsOf(address account) external view returns (uint16) {
        uint8 t = tierOf(account);
        return t == 0 ? 0 : _discountBps[t - 1];
    }

    /// @notice Full tier table.
    function getTiers() external view returns (uint256[] memory thresholds, uint16[] memory discountBps) {
        return (_thresholds, _discountBps);
    }

    /// @notice Number of configured tiers.
    function tierCount() external view returns (uint256) {
        return _thresholds.length;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice Replaces the tier table. Thresholds strictly ascending and > 0, discounts <= 5000 bps,
    ///         equal lengths, at most 8 tiers. Empty arrays remove all tiers.
    function setTiers(uint256[] calldata thresholds, uint16[] calldata discountBps) external onlyOwner {
        uint256 n = thresholds.length;
        if (n != discountBps.length) revert LengthMismatch();
        if (n > MAX_TIERS) revert TooManyTiers(n);
        for (uint256 i; i < n; ++i) {
            if (i == 0 ? thresholds[0] == 0 : thresholds[i] <= thresholds[i - 1]) revert InvalidThreshold(i);
            if (discountBps[i] > MAX_DISCOUNT_BPS) revert DiscountTooHigh(i, discountBps[i]);
        }
        _thresholds = thresholds;
        _discountBps = discountBps;
        emit TiersUpdated(thresholds, discountBps);
    }

    /// @notice Sets the unstake cooldown (<= 30 days). Applies to future requests only.
    function setCooldown(uint64 newCooldown) external onlyOwner {
        if (newCooldown > MAX_COOLDOWN) revert CooldownTooLong(newCooldown);
        cooldown = newCooldown;
        emit CooldownUpdated(newCooldown);
    }
}
