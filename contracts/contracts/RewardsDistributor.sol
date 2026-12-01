// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title RewardsDistributor
/// @notice Merkle-based distribution of PLATFORM CREDIT. No tokens move: a successful claim emits
///         `CreditClaimed`, which the Hollow backend observes to credit the account off-chain.
/// @dev Leaves are OpenZeppelin StandardMerkleTree compatible with types
///      `["uint64","address","uint256"]` = (epoch, account, amount):
///      `leaf = keccak256(bytes.concat(keccak256(abi.encode(epoch, account, amount))))`.
///      Each root has a challenge window before claims open, during which the owner can revoke it.
contract RewardsDistributor is Ownable2Step, Pausable {
    /// @notice Per-epoch distribution data.
    /// @param root Merkle root (0 = not posted).
    /// @param total Maximum total credit claimable in the epoch.
    /// @param claimed Total credit claimed so far.
    /// @param claimableAt Timestamp at which claims open.
    struct EpochData {
        bytes32 root;
        uint256 total;
        uint256 claimed;
        uint256 claimableAt;
    }

    /// @notice Maximum challenge window.
    uint64 public constant MAX_CHALLENGE_WINDOW = 7 days;

    /// @notice Address allowed to post roots.
    address public signer;

    /// @notice Delay between `postRoot` and the opening of claims.
    uint64 public challengeWindow;

    /// @notice Epoch data.
    mapping(uint64 epoch => EpochData data) public epochs;

    /// @notice Whether `account` already claimed in `epoch`.
    mapping(uint64 epoch => mapping(address account => bool done)) public claimed;

    /// @notice Emitted when a root is posted.
    event RootPosted(uint64 indexed epoch, bytes32 root, uint256 total, uint256 claimableAt);
    /// @notice Emitted when a root is revoked (the epoch can then be re-posted).
    event RootRevoked(uint64 indexed epoch);
    /// @notice Emitted on a successful claim; the backend credits `amount` to `account`.
    event CreditClaimed(uint64 indexed epoch, address indexed account, uint256 amount);
    /// @notice Emitted when the root signer changes.
    event SignerUpdated(address indexed previousSigner, address indexed newSigner);
    /// @notice Emitted when the challenge window changes.
    event ChallengeWindowUpdated(uint64 challengeWindow);

    /// @notice Caller is not the signer.
    error NotSigner(address caller);
    /// @notice A required address is zero.
    error ZeroAddress();
    /// @notice Root is zero.
    error ZeroRoot();
    /// @notice Amount / total is zero.
    error ZeroAmount();
    /// @notice Epoch already has a (non-revoked) root.
    error EpochAlreadyPosted(uint64 epoch);
    /// @notice Epoch has no root.
    error EpochNotPosted(uint64 epoch);
    /// @notice Epoch already has claims; it can no longer be revoked.
    error EpochHasClaims(uint64 epoch);
    /// @notice Claims for the epoch are not open yet.
    error ClaimNotOpen(uint64 epoch, uint256 claimableAt);
    /// @notice Account already claimed in this epoch.
    error AlreadyClaimed(uint64 epoch, address account);
    /// @notice Merkle proof is invalid.
    error InvalidProof();
    /// @notice Claim would exceed the epoch total.
    error ExceedsEpochTotal(uint64 epoch, uint256 claimedAfter, uint256 total);
    /// @notice Challenge window exceeds the maximum.
    error ChallengeWindowTooLong(uint64 challengeWindow);

    modifier onlySigner() {
        if (msg.sender != signer) revert NotSigner(msg.sender);
        _;
    }

    /// @param initialOwner Owner (can revoke roots, rotate signer, pause).
    /// @param signer_ Root poster (backend).
    /// @param challengeWindow_ Delay before claims open (<= 7 days).
    constructor(address initialOwner, address signer_, uint64 challengeWindow_) Ownable(initialOwner) {
        if (signer_ == address(0)) revert ZeroAddress();
        if (challengeWindow_ > MAX_CHALLENGE_WINDOW) revert ChallengeWindowTooLong(challengeWindow_);
        signer = signer_;
        challengeWindow = challengeWindow_;
        emit SignerUpdated(address(0), signer_);
        emit ChallengeWindowUpdated(challengeWindow_);
    }

    /// @notice Posts the Merkle root for `epoch`. Each epoch can be posted once unless revoked.
    function postRoot(uint64 epoch, bytes32 root, uint256 total) external onlySigner whenNotPaused {
        if (root == bytes32(0)) revert ZeroRoot();
        if (total == 0) revert ZeroAmount();
        EpochData storage e = epochs[epoch];
        if (e.root != bytes32(0)) revert EpochAlreadyPosted(epoch);
        uint256 claimableAt = block.timestamp + challengeWindow;
        e.root = root;
        e.total = total;
        e.claimed = 0;
        e.claimableAt = claimableAt;
        emit RootPosted(epoch, root, total, claimableAt);
    }

    /// @notice Revokes the root of `epoch`. Only possible before any claim in that epoch.
    function revokeRoot(uint64 epoch) external onlyOwner {
        EpochData storage e = epochs[epoch];
        if (e.root == bytes32(0)) revert EpochNotPosted(epoch);
        if (e.claimed != 0) revert EpochHasClaims(epoch);
        delete epochs[epoch];
        emit RootRevoked(epoch);
    }

    /// @notice Claims `amount` of credit for `account` in `epoch`. Callable by anyone.
    function claim(uint64 epoch, address account, uint256 amount, bytes32[] calldata proof) external whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        EpochData storage e = epochs[epoch];
        bytes32 root = e.root;
        if (root == bytes32(0)) revert EpochNotPosted(epoch);
        if (block.timestamp < e.claimableAt) revert ClaimNotOpen(epoch, e.claimableAt);
        if (claimed[epoch][account]) revert AlreadyClaimed(epoch, account);

        bytes32 leaf = keccak256(bytes.concat(keccak256(abi.encode(epoch, account, amount))));
        if (!MerkleProof.verifyCalldata(proof, root, leaf)) revert InvalidProof();

        uint256 claimedAfter = e.claimed + amount;
        if (claimedAfter > e.total) revert ExceedsEpochTotal(epoch, claimedAfter, e.total);

        claimed[epoch][account] = true;
        e.claimed = claimedAfter;
        emit CreditClaimed(epoch, account, amount);
    }

    /// @notice Sets the root signer.
    function setSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert ZeroAddress();
        emit SignerUpdated(signer, newSigner);
        signer = newSigner;
    }

    /// @notice Sets the challenge window for future roots (<= 7 days).
    function setChallengeWindow(uint64 newWindow) external onlyOwner {
        if (newWindow > MAX_CHALLENGE_WINDOW) revert ChallengeWindowTooLong(newWindow);
        challengeWindow = newWindow;
        emit ChallengeWindowUpdated(newWindow);
    }

    /// @notice Pauses posting and claiming.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Unpauses posting and claiming.
    function unpause() external onlyOwner {
        _unpause();
    }
}
