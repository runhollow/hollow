// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title ReceiptAnchor
/// @notice Anchors Merkle roots of batches of off-chain inference receipts so anyone can later
///         prove a receipt was included in a published batch.
/// @dev Epochs are strictly increasing (the first anchored epoch must be >= 1, since
///      `latestEpoch() == 0` means "nothing anchored yet") and anchors are immutable.
///      `verify` takes the FINAL leaf (already double-hashed, StandardMerkleTree style).
contract ReceiptAnchor is Ownable2Step {
    /// @notice An anchored batch.
    struct Anchor {
        bytes32 root;
        uint64 count;
        uint64 anchoredAt;
    }

    /// @notice Address allowed to anchor.
    address public signer;

    uint64 private _latestEpoch;
    mapping(uint64 epoch => Anchor anchor) private _anchors;

    /// @notice Emitted when a batch root is anchored.
    event Anchored(uint64 indexed epoch, bytes32 root, uint64 count);
    /// @notice Emitted when the signer changes.
    event SignerUpdated(address indexed previousSigner, address indexed newSigner);

    /// @notice Caller is not the signer.
    error NotSigner(address caller);
    /// @notice A required address is zero.
    error ZeroAddress();
    /// @notice Root is zero.
    error ZeroRoot();
    /// @notice Count is zero.
    error EmptyBatch();
    /// @notice `epoch` is not greater than the latest anchored epoch.
    error EpochNotIncreasing(uint64 epoch, uint64 latestEpoch);

    modifier onlySigner() {
        if (msg.sender != signer) revert NotSigner(msg.sender);
        _;
    }

    /// @param initialOwner Owner (rotates the signer).
    /// @param signer_ Anchoring backend address.
    constructor(address initialOwner, address signer_) Ownable(initialOwner) {
        if (signer_ == address(0)) revert ZeroAddress();
        signer = signer_;
        emit SignerUpdated(address(0), signer_);
    }

    /// @notice Anchors `root` for `epoch` covering `count` receipts.
    function anchor(uint64 epoch, bytes32 root, uint64 count) external onlySigner {
        if (root == bytes32(0)) revert ZeroRoot();
        if (count == 0) revert EmptyBatch();
        if (epoch <= _latestEpoch) revert EpochNotIncreasing(epoch, _latestEpoch);
        _latestEpoch = epoch;
        _anchors[epoch] = Anchor({root: root, count: count, anchoredAt: uint64(block.timestamp)});
        emit Anchored(epoch, root, count);
    }

    /// @notice Root anchored for `epoch` (0 if none).
    function rootOf(uint64 epoch) external view returns (bytes32) {
        return _anchors[epoch].root;
    }

    /// @notice Full anchor record for `epoch`.
    function getAnchor(uint64 epoch) external view returns (Anchor memory) {
        return _anchors[epoch];
    }

    /// @notice Latest anchored epoch (0 if none).
    function latestEpoch() external view returns (uint64) {
        return _latestEpoch;
    }

    /// @notice Whether `leaf` (final, double-hashed) is included in the batch of `epoch`.
    /// @return False if the epoch has no anchor or the proof is invalid.
    function verify(uint64 epoch, bytes32 leaf, bytes32[] calldata proof) external view returns (bool) {
        bytes32 root = _anchors[epoch].root;
        if (root == bytes32(0)) return false;
        return MerkleProof.verifyCalldata(proof, root, leaf);
    }

    /// @notice Sets the anchoring signer.
    function setSigner(address newSigner) external onlyOwner {
        if (newSigner == address(0)) revert ZeroAddress();
        emit SignerUpdated(signer, newSigner);
        signer = newSigner;
    }
}
