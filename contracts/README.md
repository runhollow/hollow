# @hollow/contracts

Smart contracts for the Hollow AI-inference gateway. This is a standalone npm project. It is not
part of the parent npm workspaces. It uses Hardhat 3 with viem, the node:test runner and Solidity
(forge-std) fuzz and invariant tests, OpenZeppelin Contracts 5.x and solc 0.8.28 (target `cancun`).

## Contracts

| Contract | Purpose | Roles |
|---|---|---|
| `HollowToken` | Fixed-supply ERC-20 with Permit (EIP-2612) and Votes. The clock is timestamp based (ERC-6372 `mode=timestamp`). The whole supply is minted in the constructor. It has no mint, tax or blacklist. | none |
| `DepositVault` | Users deposit allow-listed tokens for an off-chain `accountRef`. The vault emits `Deposited` with the amount it actually received (balance delta, so fee-on-transfer tokens are safe). `depositWithPermit` still works if someone front-runs the permit. The treasury takes funds out through a timelocked sweep (`queueSweep`, then `executeSweep` after `sweepDelay` of at least 1h, or `cancelSweep`). | owner (Ownable2Step): allow-list, pause, sweeps |
| `WithdrawalGateway` | Pays out EIP-712 vouchers signed by the backend: `Withdrawal(address account,address token,uint256 amount,uint256 nonce,uint256 deadline)` under domain `"Static Withdrawals"`, version `"1"`. Anyone can relay a voucher, and funds always go to `account`. Nonces are global and single-use. Each token has a global daily limit and a per-account daily limit (0 means the token is disabled). The signer can be an ERC-1271 contract. | owner: signer, limits, pause, rescue. signer: signs vouchers off-chain |
| `StakingTiers` | Stake HOLLOW to reach discount tiers (at most 8, at most 5000 bps each). Unstaking has two steps: `requestUnstake` moves tokens into a pending bucket that stops counting toward the tier, and `withdraw` releases them after the cooldown (at most 30 days). | owner: tiers, cooldown |
| `RewardsDistributor` | Merkle distribution of platform credit. No tokens move: the backend credits the account when it sees `CreditClaimed`. The signer posts a root for each epoch. Claims open after the challenge window (at most 7 days). The owner can revoke a root before its first claim. Leaves are compatible with OZ `StandardMerkleTree` using `["uint64","address","uint256"]` = (epoch, account, amount). | signer: postRoot. owner: revoke, signer, window, pause |
| `ReceiptAnchor` | Anchors Merkle roots of receipt batches. Epochs must strictly increase (the first one must be at least 1), and anchors cannot change. `verify(epoch, leaf, proof)` takes the final double-hashed leaf. | signer: anchor. owner: signer |
| `ProviderRegistry` | Registry of TEE ("sealed") model providers that stake native ETH. A provider registers (inactive), is approved by the owner, and must be re-approved after `updateMeasurement`. The owner calls `deactivate` or the operator calls `requestExit`, and after `exitDelay` the operator can `exit` to recover the remaining stake. The owner can `slash` until the provider exits. | owner: approve, deactivate, slash, config. operator: measurement, addStake, requestExit, exit |
| `mocks/MockStable` | Local or test 6-decimal stablecoin with permit and an open `mint`. Never deploy it to a real network. | none |

`mocks/MockFeeOnTransferToken` and `mocks/MockERC1271Wallet` exist only for tests and are not exported.

Every owned contract uses `Ownable2Step` (`transferOwnership`, then `acceptOwnership`). If the owner
renounces ownership, that contract's admin functions are frozen for good.

## Commands

```bash
npm install
npm run compile          # hardhat build
npm test                 # Solidity fuzz/invariant tests + TypeScript (node:test + viem) tests
npm run test:sol         # Solidity tests only
npm run test:ts          # TypeScript tests only
npm run typecheck        # tsc --noEmit
npm run deploy:local     # deploy everything to the in-process Hardhat network -> deployments/31337.json
npm run node             # start a persistent local node on :8545, then in another terminal:
npm run deploy:localhost # deploy to it -> deployments/31337.json
npx hardhat run --network baseFork scripts/fork-check.ts  # Base mainnet fork: real USDC, no real funds
npm run export-abis      # writes ../packages/chain/src/abi/generated.ts (xxxAbi `as const` exports)
```

The deploy script refuses to run on any chain other than 31337 or 1337. For local convenience it
also mints 1,000,000 mock USDC to the deployer and to the WithdrawalGateway.

To reproduce the randomized TypeScript tests with a different seed, set `HOLLOW_TEST_SEED=<int>`.
The default seed is derived from each test's label.
