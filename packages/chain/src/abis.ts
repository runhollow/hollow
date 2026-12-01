// Human-readable ABIs for exactly what the backend reads and calls. A test checks them against the compiled
// contracts (src/abi/generated.ts, written by `npm run export-abis` in /contracts).
import { parseAbi, parseAbiItem } from "viem";

export const TRANSFER_EVENT = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");

export const depositVaultAbi = parseAbi([
  "event Deposited(bytes32 indexed accountRef, address indexed token, address indexed from, uint256 amount)",
  "function deposit(address token, uint256 amount, bytes32 accountRef)",
  "function depositWithPermit(address token, uint256 amount, bytes32 accountRef, uint256 deadline, uint8 v, bytes32 r, bytes32 s)",
  "function queueSweep(address token, address to, uint256 amount) returns (bytes32)",
  "function executeSweep(bytes32 id)",
]);

export const withdrawalGatewayAbi = parseAbi([
  "struct Withdrawal { address account; address token; uint256 amount; uint256 nonce; uint256 deadline; }",
  "event Withdrawn(address indexed account, address indexed token, uint256 amount, uint256 indexed nonce)",
  "function withdraw(Withdrawal w, bytes signature)",
  "function usedNonce(uint256 nonce) view returns (bool)",
]);

export const stakingTiersAbi = parseAbi([
  "event Staked(address indexed account, uint256 amount, uint256 total)",
  "event UnstakeRequested(address indexed account, uint256 amount, uint256 unlockAt)",
  "event Unstaked(address indexed account, uint256 amount)",
  "function stakedOf(address account) view returns (uint256)",
  "function tierOf(address account) view returns (uint8)",
  "function discountBpsOf(address account) view returns (uint16)",
]);

export const rewardsDistributorAbi = parseAbi([
  "event RootPosted(uint64 indexed epoch, bytes32 root, uint256 total, uint256 claimableAt)",
  "event CreditClaimed(uint64 indexed epoch, address indexed account, uint256 amount)",
  "function postRoot(uint64 epoch, bytes32 root, uint256 total)",
  "function claim(uint64 epoch, address account, uint256 amount, bytes32[] proof)",
]);

export const receiptAnchorAbi = parseAbi([
  "event Anchored(uint64 indexed epoch, bytes32 root, uint64 count)",
  "function anchor(uint64 epoch, bytes32 root, uint64 count)",
  "function rootOf(uint64 epoch) view returns (bytes32)",
  "function latestEpoch() view returns (uint64)",
]);

export const eip3009Abi = parseAbi([
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
]);

export const univ3PoolAbi = parseAbi(["function observe(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)"]);
