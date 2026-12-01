// x402 "exact" scheme on EVM: the client signs an EIP-3009 transferWithAuthorization for the asset and sends it
// base64-encoded in the X-PAYMENT header. We verify the signature off-chain, serve, and the signer settles on-chain.
import { getAddress, recoverTypedDataAddress, type Hex } from "viem";
import { networkName } from "./chains";

export const TRANSFER_WITH_AUTH_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export type PaymentRequirements = {
  scheme: "exact";
  network: string;
  maxAmountRequired: string;
  resource: string;
  description: string;
  mimeType: string;
  payTo: Hex;
  maxTimeoutSeconds: number;
  asset: Hex;
  extra: { name: string; version: string };
};
export type Authorization = { from: Hex; to: Hex; value: string; validAfter: string; validBefore: string; nonce: Hex };
export type PaymentPayload = { x402Version: 1; scheme: "exact"; network: string; payload: { signature: Hex; authorization: Authorization } };

export function requirements(p: { chainId: number; asset: Hex; payTo: Hex; amount: bigint; resource: string; name: string; version: string }): PaymentRequirements {
  return {
    scheme: "exact", network: networkName(p.chainId), maxAmountRequired: p.amount.toString(), resource: p.resource,
    description: "Prepaid inference credit; unused credit stays on the paying wallet's balance.", mimeType: "application/json",
    payTo: p.payTo, maxTimeoutSeconds: 120, asset: p.asset, extra: { name: p.name, version: p.version },
  };
}

export const encodePayment = (p: PaymentPayload) => Buffer.from(JSON.stringify(p)).toString("base64");
export function decodePayment(header: string): PaymentPayload {
  const p = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as PaymentPayload;
  if (p?.x402Version !== 1 || p.scheme !== "exact" || !p.payload?.authorization || !p.payload.signature) throw new Error("malformed X-PAYMENT");
  return p;
}

/** Off-chain verification. Returns the payer or a reason. Replay (nonce reuse) is checked by the caller in the DB. */
export async function verifyPayment(p: PaymentPayload, req: PaymentRequirements, chainId: number, nowSec = Math.floor(Date.now() / 1000)) {
  const a = p.payload.authorization;
  if (p.network !== req.network) return { ok: false as const, reason: "wrong network" };
  if (getAddress(a.to) !== getAddress(req.payTo)) return { ok: false as const, reason: "wrong recipient" };
  if (BigInt(a.value) < BigInt(req.maxAmountRequired)) return { ok: false as const, reason: "amount too low" };
  if (BigInt(a.validAfter) > BigInt(nowSec) || BigInt(a.validBefore) <= BigInt(nowSec + 5)) return { ok: false as const, reason: "authorization not valid now" };
  const signer = await recoverTypedDataAddress({
    domain: { name: req.extra.name, version: req.extra.version, chainId, verifyingContract: req.asset },
    types: TRANSFER_WITH_AUTH_TYPES, primaryType: "TransferWithAuthorization",
    message: { from: a.from, to: a.to, value: BigInt(a.value), validAfter: BigInt(a.validAfter), validBefore: BigInt(a.validBefore), nonce: a.nonce },
    signature: p.payload.signature,
  }).catch(() => null);
  if (!signer || getAddress(signer) !== getAddress(a.from)) return { ok: false as const, reason: "bad signature" };
  return { ok: true as const, payer: getAddress(a.from), value: BigInt(a.value) };
}
