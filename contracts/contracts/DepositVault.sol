// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title DepositVault
/// @notice Receives user deposits of allow-listed ERC-20 tokens and emits an event that the
///         Hollow backend uses to credit an off-chain account (`accountRef`).
/// @dev Deposits credit `accountRef` regardless of `msg.sender`, so anyone can top up any account.
///      The credited amount is the balance delta, which makes the vault safe for fee-on-transfer
///      tokens. Treasury withdrawals go through a timelocked sweep queue (`sweepDelay`).
contract DepositVault is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice A queued treasury sweep.
    /// @param token Token to transfer out.
    /// @param to Receiver.
    /// @param amount Amount to transfer.
    /// @param eta Earliest timestamp at which the sweep may execute (0 = not queued).
    struct Sweep {
        address token;
        address to;
        uint256 amount;
        uint256 eta;
    }

    /// @notice Minimum allowed `sweepDelay`.
    uint256 public constant MIN_SWEEP_DELAY = 1 hours;

    /// @notice Delay between `queueSweep` and the earliest `executeSweep`.
    uint256 public immutable sweepDelay;

    /// @notice Whether a token is accepted for deposits.
    mapping(address token => bool allowed) public isTokenAllowed;

    /// @notice Queued sweeps by id.
    mapping(bytes32 id => Sweep sweep) public sweeps;

    /// @notice Monotonic counter mixed into sweep ids so identical sweeps get distinct ids.
    uint256 public sweepNonce;

    /// @notice Emitted on every successful deposit.
    /// @param accountRef Off-chain account reference credited.
    /// @param token Deposited token.
    /// @param from Address the tokens were pulled from (msg.sender).
    /// @param amount Amount actually received by the vault.
    event Deposited(bytes32 indexed accountRef, address indexed token, address indexed from, uint256 amount);
    /// @notice Emitted when a token is added to / removed from the allow-list.
    event TokenAllowed(address indexed token, bool allowed);
    /// @notice Emitted when a sweep is queued.
    event SweepQueued(bytes32 indexed id, address token, address to, uint256 amount, uint256 eta);
    /// @notice Emitted when a sweep is executed.
    event SweepExecuted(bytes32 indexed id);
    /// @notice Emitted when a sweep is cancelled.
    event SweepCancelled(bytes32 indexed id);

    /// @notice `sweepDelay` below `MIN_SWEEP_DELAY`.
    error SweepDelayTooShort(uint256 provided, uint256 minimum);
    /// @notice Amount is zero.
    error ZeroAmount();
    /// @notice A required address is zero.
    error ZeroAddress();
    /// @notice `accountRef` is zero.
    error InvalidAccountRef();
    /// @notice Token is not on the allow-list.
    error TokenNotAllowed(address token);
    /// @notice The vault's balance did not increase.
    error NothingReceived();
    /// @notice Permit failed and the existing allowance is insufficient.
    error PermitFailed();
    /// @notice No sweep is queued under this id.
    error SweepNotQueued(bytes32 id);
    /// @notice The sweep's timelock has not elapsed yet.
    error SweepNotReady(bytes32 id, uint256 eta);

    /// @param initialOwner Owner (treasury / multisig).
    /// @param sweepDelay_ Timelock for sweeps, at least 1 hour.
    constructor(address initialOwner, uint256 sweepDelay_) Ownable(initialOwner) {
        if (sweepDelay_ < MIN_SWEEP_DELAY) revert SweepDelayTooShort(sweepDelay_, MIN_SWEEP_DELAY);
        sweepDelay = sweepDelay_;
    }

    // ---------------------------------------------------------------------
    // Deposits
    // ---------------------------------------------------------------------

    /// @notice Deposits `amount` of `token` (pulled from msg.sender) and credits `accountRef`.
    /// @dev Requires a prior ERC-20 approval.
    function deposit(address token, uint256 amount, bytes32 accountRef) external whenNotPaused nonReentrant {
        _deposit(token, amount, accountRef);
    }

    /// @notice Same as `deposit`, but first applies an EIP-2612 permit from msg.sender.
    /// @dev If the permit call fails (e.g. it was front-run and the nonce is already consumed) the
    ///      deposit still proceeds as long as the current allowance covers `amount`.
    function depositWithPermit(
        address token,
        uint256 amount,
        bytes32 accountRef,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external whenNotPaused nonReentrant {
        try IERC20Permit(token).permit(msg.sender, address(this), amount, deadline, v, r, s) {}
        catch {
            if (IERC20(token).allowance(msg.sender, address(this)) < amount) revert PermitFailed();
        }
        _deposit(token, amount, accountRef);
    }

    function _deposit(address token, uint256 amount, bytes32 accountRef) private {
        if (amount == 0) revert ZeroAmount();
        if (accountRef == bytes32(0)) revert InvalidAccountRef();
        if (!isTokenAllowed[token]) revert TokenNotAllowed(token);

        IERC20 t = IERC20(token);
        uint256 balanceBefore = t.balanceOf(address(this));
        t.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = t.balanceOf(address(this)) - balanceBefore;
        if (received == 0) revert NothingReceived();

        emit Deposited(accountRef, token, msg.sender, received);
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice Adds or removes `token` from the deposit allow-list.
    function setTokenAllowed(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        isTokenAllowed[token] = allowed;
        emit TokenAllowed(token, allowed);
    }

    /// @notice Pauses deposits.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Unpauses deposits.
    function unpause() external onlyOwner {
        _unpause();
    }

    // ---------------------------------------------------------------------
    // Timelocked treasury sweep
    // ---------------------------------------------------------------------

    /// @notice Queues a transfer of `amount` of `token` to `to`, executable after `sweepDelay`.
    /// @return id Identifier of the queued sweep.
    function queueSweep(address token, address to, uint256 amount) external onlyOwner returns (bytes32 id) {
        if (token == address(0) || to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        uint256 eta = block.timestamp + sweepDelay;
        id = keccak256(abi.encode(block.chainid, address(this), sweepNonce++, token, to, amount));
        sweeps[id] = Sweep({token: token, to: to, amount: amount, eta: eta});
        emit SweepQueued(id, token, to, amount, eta);
    }

    /// @notice Executes a queued sweep whose timelock has elapsed. Works while paused.
    function executeSweep(bytes32 id) external onlyOwner nonReentrant {
        Sweep memory sw = sweeps[id];
        if (sw.eta == 0) revert SweepNotQueued(id);
        if (block.timestamp < sw.eta) revert SweepNotReady(id, sw.eta);
        delete sweeps[id];
        IERC20(sw.token).safeTransfer(sw.to, sw.amount);
        emit SweepExecuted(id);
    }

    /// @notice Cancels a queued sweep.
    function cancelSweep(bytes32 id) external onlyOwner {
        if (sweeps[id].eta == 0) revert SweepNotQueued(id);
        delete sweeps[id];
        emit SweepCancelled(id);
    }
}
