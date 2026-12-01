// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";
import {Time} from "@openzeppelin/contracts/utils/types/Time.sol";

/// @title HollowToken
/// @notice Fixed-supply governance/utility token of the Hollow network.
/// @dev The entire supply is minted once in the constructor. There is no mint function,
///      no owner, no transfer tax and no blacklist. Voting checkpoints use timestamps
///      (ERC-6372 `mode=timestamp`) so governance is independent of block times.
contract HollowToken is ERC20, ERC20Permit, ERC20Votes {
    /// @notice Thrown when the constructor recipient is the zero address.
    error HollowTokenZeroRecipient();
    /// @notice Thrown when the constructor supply is zero.
    error HollowTokenZeroSupply();

    /// @param name_ ERC-20 name (also used as the EIP-712 domain name for permits).
    /// @param symbol_ ERC-20 symbol.
    /// @param supply Total fixed supply (18 decimals), minted to `recipient`.
    /// @param recipient Receiver of the whole supply.
    constructor(string memory name_, string memory symbol_, uint256 supply, address recipient)
        ERC20(name_, symbol_)
        ERC20Permit(name_)
    {
        if (recipient == address(0)) revert HollowTokenZeroRecipient();
        if (supply == 0) revert HollowTokenZeroSupply();
        _mint(recipient, supply);
    }

    /// @notice ERC-6372 clock: the current block timestamp.
    function clock() public view override returns (uint48) {
        return Time.timestamp();
    }

    /// @notice ERC-6372 clock mode descriptor.
    // solhint-disable-next-line func-name-mixedcase
    function CLOCK_MODE() public pure override returns (string memory) {
        return "mode=timestamp";
    }

    /// @inheritdoc ERC20
    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
    }

    /// @inheritdoc ERC20Permit
    function nonces(address owner) public view override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }
}
