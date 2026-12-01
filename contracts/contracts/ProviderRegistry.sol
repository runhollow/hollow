// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Address} from "@openzeppelin/contracts/utils/Address.sol";

/// @title ProviderRegistry
/// @notice Registry of TEE-backed ("sealed") model providers. Operators stake native ETH, publish
///         the enclave measurement and endpoint, and must be approved by the owner to become active.
/// @dev Lifecycle: register (inactive) -> approve (active) -> [updateMeasurement -> inactive,
///      needs re-approval] -> deactivate (by owner) or requestExit (by operator) -> after
///      `exitDelay`, the operator can `exit` and recover the remaining stake. The owner can slash
///      at any point before exit. A provider id can never be reused.
contract ProviderRegistry is Ownable2Step, ReentrancyGuard {
    /// @notice Provider record.
    /// @param operator Address that registered and controls the provider.
    /// @param measurement TEE measurement (e.g. MRENCLAVE / launch digest).
    /// @param endpoint Public endpoint URL.
    /// @param stake Native ETH stake currently held.
    /// @param active Whether the provider is approved and serving.
    /// @param exited Whether the operator has exited (record is frozen).
    /// @param registeredAt Registration timestamp.
    /// @param deactivatedAt Timestamp of deactivation / exit request (0 = not deactivated).
    struct Provider {
        address operator;
        bytes32 measurement;
        string endpoint;
        uint256 stake;
        bool active;
        bool exited;
        uint64 registeredAt;
        uint64 deactivatedAt;
    }

    /// @notice Maximum endpoint length in bytes.
    uint256 public constant MAX_ENDPOINT_LENGTH = 512;
    /// @notice Maximum exit delay.
    uint64 public constant MAX_EXIT_DELAY = 90 days;

    /// @notice Minimum ETH stake to register / be approved.
    uint256 public minStake;
    /// @notice Delay between deactivation and exit.
    uint64 public exitDelay;

    mapping(bytes32 providerId => Provider provider) private _providers;

    /// @notice Emitted on registration.
    event ProviderRegistered(
        bytes32 indexed providerId, address indexed operator, bytes32 measurement, string endpoint, uint256 stake
    );
    /// @notice Emitted when the owner approves a provider.
    event ProviderApproved(bytes32 indexed providerId);
    /// @notice Emitted when a provider is deactivated (`by` = owner or operator via requestExit).
    event ProviderDeactivated(bytes32 indexed providerId, address indexed by);
    /// @notice Emitted when the operator changes the measurement (provider becomes inactive).
    event MeasurementUpdated(bytes32 indexed providerId, bytes32 oldMeasurement, bytes32 newMeasurement);
    /// @notice Emitted when the operator adds stake.
    event StakeAdded(bytes32 indexed providerId, uint256 amount, uint256 newStake);
    /// @notice Emitted when the owner slashes stake.
    event Slashed(bytes32 indexed providerId, uint256 amount, address indexed to);
    /// @notice Emitted when the operator exits and recovers the remaining stake.
    event ProviderExited(bytes32 indexed providerId, address indexed operator, uint256 amount);
    /// @notice Emitted when the minimum stake changes.
    event MinStakeUpdated(uint256 minStake);
    /// @notice Emitted when the exit delay changes.
    event ExitDelayUpdated(uint64 exitDelay);

    /// @notice A required value is zero.
    error ZeroValue();
    /// @notice A required address is zero.
    error ZeroAddress();
    /// @notice Endpoint empty or too long.
    error InvalidEndpoint();
    /// @notice Provider id already used.
    error ProviderExists(bytes32 providerId);
    /// @notice Provider not registered.
    error ProviderNotFound(bytes32 providerId);
    /// @notice Provider already exited.
    error ProviderHasExited(bytes32 providerId);
    /// @notice Caller is not the provider operator.
    error NotOperator(bytes32 providerId, address caller);
    /// @notice `msg.value` / stake below `minStake`.
    error InsufficientStake(uint256 provided, uint256 required);
    /// @notice Provider already active.
    error AlreadyActive(bytes32 providerId);
    /// @notice Provider already deactivated.
    error AlreadyDeactivated(bytes32 providerId);
    /// @notice Provider not deactivated.
    error NotDeactivated(bytes32 providerId);
    /// @notice Exit delay not elapsed.
    error ExitNotReady(bytes32 providerId, uint256 readyAt);
    /// @notice Slash amount exceeds stake.
    error SlashExceedsStake(uint256 amount, uint256 stake);
    /// @notice Exit delay too long.
    error ExitDelayTooLong(uint64 exitDelay);

    /// @param initialOwner Owner (approves, deactivates and slashes providers).
    /// @param minStake_ Minimum ETH stake.
    /// @param exitDelay_ Delay between deactivation and exit (<= 90 days).
    constructor(address initialOwner, uint256 minStake_, uint64 exitDelay_) Ownable(initialOwner) {
        if (exitDelay_ > MAX_EXIT_DELAY) revert ExitDelayTooLong(exitDelay_);
        minStake = minStake_;
        exitDelay = exitDelay_;
        emit MinStakeUpdated(minStake_);
        emit ExitDelayUpdated(exitDelay_);
    }

    // ---------------------------------------------------------------------
    // Operator actions
    // ---------------------------------------------------------------------

    /// @notice Registers a provider with `msg.value` as stake. The provider starts inactive.
    function register(bytes32 providerId, bytes32 measurement, string calldata endpoint) external payable {
        if (providerId == bytes32(0) || measurement == bytes32(0)) revert ZeroValue();
        uint256 len = bytes(endpoint).length;
        if (len == 0 || len > MAX_ENDPOINT_LENGTH) revert InvalidEndpoint();
        if (_providers[providerId].operator != address(0)) revert ProviderExists(providerId);
        if (msg.value < minStake) revert InsufficientStake(msg.value, minStake);

        _providers[providerId] = Provider({
            operator: msg.sender,
            measurement: measurement,
            endpoint: endpoint,
            stake: msg.value,
            active: false,
            exited: false,
            registeredAt: uint64(block.timestamp),
            deactivatedAt: 0
        });
        emit ProviderRegistered(providerId, msg.sender, measurement, endpoint, msg.value);
    }

    /// @notice Updates the TEE measurement; the provider becomes inactive until re-approved.
    function updateMeasurement(bytes32 providerId, bytes32 measurement) external {
        Provider storage p = _operatorProvider(providerId);
        if (measurement == bytes32(0)) revert ZeroValue();
        bytes32 old = p.measurement;
        p.measurement = measurement;
        p.active = false;
        emit MeasurementUpdated(providerId, old, measurement);
    }

    /// @notice Adds `msg.value` to the provider stake.
    function addStake(bytes32 providerId) external payable {
        Provider storage p = _operatorProvider(providerId);
        if (msg.value == 0) revert ZeroValue();
        p.stake += msg.value;
        emit StakeAdded(providerId, msg.value, p.stake);
    }

    /// @notice Operator-initiated deactivation, starting the exit delay.
    function requestExit(bytes32 providerId) external {
        Provider storage p = _operatorProvider(providerId);
        _deactivate(providerId, p);
    }

    /// @notice Withdraws the remaining stake after deactivation + `exitDelay`.
    function exit(bytes32 providerId) external nonReentrant {
        Provider storage p = _operatorProvider(providerId);
        if (p.deactivatedAt == 0) revert NotDeactivated(providerId);
        uint256 readyAt = uint256(p.deactivatedAt) + exitDelay;
        if (block.timestamp < readyAt) revert ExitNotReady(providerId, readyAt);
        uint256 amount = p.stake;
        p.stake = 0;
        p.exited = true;
        p.active = false;
        emit ProviderExited(providerId, msg.sender, amount);
        if (amount > 0) Address.sendValue(payable(msg.sender), amount);
    }

    // ---------------------------------------------------------------------
    // Owner actions
    // ---------------------------------------------------------------------

    /// @notice Approves (activates) a provider. Clears any pending deactivation.
    function approve(bytes32 providerId) external onlyOwner {
        Provider storage p = _liveProvider(providerId);
        if (p.active) revert AlreadyActive(providerId);
        if (p.stake < minStake) revert InsufficientStake(p.stake, minStake);
        p.active = true;
        p.deactivatedAt = 0;
        emit ProviderApproved(providerId);
    }

    /// @notice Deactivates a provider and starts its exit delay.
    function deactivate(bytes32 providerId) external onlyOwner {
        Provider storage p = _liveProvider(providerId);
        _deactivate(providerId, p);
    }

    /// @notice Slashes `amount` of the provider stake to `to`.
    function slash(bytes32 providerId, uint256 amount, address to) external onlyOwner nonReentrant {
        Provider storage p = _liveProvider(providerId);
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroValue();
        if (amount > p.stake) revert SlashExceedsStake(amount, p.stake);
        p.stake -= amount;
        emit Slashed(providerId, amount, to);
        Address.sendValue(payable(to), amount);
    }

    /// @notice Sets the minimum stake (applies to new registrations and approvals).
    function setMinStake(uint256 newMinStake) external onlyOwner {
        minStake = newMinStake;
        emit MinStakeUpdated(newMinStake);
    }

    /// @notice Sets the exit delay (<= 90 days).
    function setExitDelay(uint64 newExitDelay) external onlyOwner {
        if (newExitDelay > MAX_EXIT_DELAY) revert ExitDelayTooLong(newExitDelay);
        exitDelay = newExitDelay;
        emit ExitDelayUpdated(newExitDelay);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Returns the provider record (zeroed struct if unknown).
    function getProvider(bytes32 providerId) external view returns (Provider memory) {
        return _providers[providerId];
    }

    /// @notice Whether the provider is currently approved and active.
    function isActive(bytes32 providerId) external view returns (bool) {
        return _providers[providerId].active;
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _liveProvider(bytes32 providerId) private view returns (Provider storage p) {
        p = _providers[providerId];
        if (p.operator == address(0)) revert ProviderNotFound(providerId);
        if (p.exited) revert ProviderHasExited(providerId);
    }

    function _operatorProvider(bytes32 providerId) private view returns (Provider storage p) {
        p = _liveProvider(providerId);
        if (p.operator != msg.sender) revert NotOperator(providerId, msg.sender);
    }

    function _deactivate(bytes32 providerId, Provider storage p) private {
        if (p.deactivatedAt != 0) revert AlreadyDeactivated(providerId);
        p.active = false;
        p.deactivatedAt = uint64(block.timestamp);
        emit ProviderDeactivated(providerId, msg.sender);
    }
}
