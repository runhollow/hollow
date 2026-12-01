// EIP-712 withdrawal vouchers for WithdrawalGateway. Signed only by apps/signer.
import { recoverTypedDataAddress, type Hex } from "viem";

export const WITHDRAWAL_TYPES = {
  Withdrawal: [
    { name: "account", type: "address" },
    { name: "token", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export type Withdrawal = { account: Hex; token: Hex; amount: bigint; nonce: bigint; deadline: bigint };
export const withdrawalDomain = (chainId: number, gateway: Hex) => ({ name: "Static Withdrawals", version: "1", chainId, verifyingContract: gateway }) as const;

export type TypedSigner = { signTypedData: (a: never) => Promise<Hex> };

export async function signWithdrawal(signer: { signTypedData: (args: { domain: ReturnType<typeof withdrawalDomain>; types: typeof WITHDRAWAL_TYPES; primaryType: "Withdrawal"; message: Withdrawal }) => Promise<Hex> }, chainId: number, gateway: Hex, w: Withdrawal) {
  return signer.signTypedData({ domain: withdrawalDomain(chainId, gateway), types: WITHDRAWAL_TYPES, primaryType: "Withdrawal", message: w });
}

export async function recoverWithdrawalSigner(chainId: number, gateway: Hex, w: Withdrawal, signature: Hex) {
  return recoverTypedDataAddress({ domain: withdrawalDomain(chainId, gateway), types: WITHDRAWAL_TYPES, primaryType: "Withdrawal", message: w, signature });
}

/** Random 256-bit nonce: the contract keeps a global used-nonce set, so collisions are the only thing to avoid. */
export const randomNonce = () => BigInt("0x" + Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))).toString("hex"));
