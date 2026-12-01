// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @title MockStable
/// @notice 6-decimal stablecoin mock with EIP-2612 permit and an OPEN mint.
/// @dev FOR TESTS AND LOCAL DEVELOPMENT ONLY. Anyone can mint any amount.
contract MockStable is ERC20, ERC20Permit {
    /// @param name_ Token name (also the EIP-712 domain name for permits).
    /// @param symbol_ Token symbol.
    constructor(string memory name_, string memory symbol_) ERC20(name_, symbol_) ERC20Permit(name_) {}

    /// @notice Stablecoin-style 6 decimals.
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Mints `amount` to `to`. Unrestricted on purpose (test token).
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
