// Sign-In with Ethereum (EIP-4361). EOAs are checked locally (no RPC); smart-contract wallets (EIP-1271) and
// not-yet-deployed wallets (EIP-6492) are checked through the chain's public client.
import { getAddress, recoverMessageAddress, type Hex, type PublicClient } from "viem";
import { parseSiweMessage } from "viem/siwe";
import { randomHex, ApiError } from "@hollow/shared";
import type { Q } from "@hollow/db";

export async function issueNonce(q: Q, ttlSeconds = 600) {
  const nonce = randomHex(16);
  await q.query("delete from siwe_nonces where expires_at < now()");
  await q.query("insert into siwe_nonces (nonce, expires_at) values ($1, now() + ($2 || ' seconds')::interval)", [nonce, String(ttlSeconds)]);
  return nonce;
}

/** One-time use: true only for the first caller with an unexpired nonce. */
export async function consumeNonce(q: Q, nonce: string) {
  return (await q.query("delete from siwe_nonces where nonce = $1 and expires_at > now() returning nonce", [nonce])).length === 1;
}

export type SiweCheck = {
  message: string;
  signature: Hex;
  domains: string[];
  allowedChainIds: number[];
  clientFor?: (chainId: number) => PublicClient | null;
  now?: Date;
};

export async function verifySiwe(q: Q, c: SiweCheck): Promise<{ address: Hex; chainId: number; walletKind: "eoa" | "1271" | "6492" }> {
  const f = parseSiweMessage(c.message);
  const now = c.now ?? new Date();
  if (!f.address || !f.nonce || !f.domain || !f.chainId) throw new ApiError("invalid_request", "Not a sign-in message");
  if (!c.domains.includes(f.domain)) throw new ApiError("invalid_request", "Message was made for another site");
  if (f.uri && !c.domains.includes(new URL(f.uri).host)) throw new ApiError("invalid_request", "Message URI is for another site");
  if (!c.allowedChainIds.includes(f.chainId)) throw new ApiError("invalid_request", `Chain ${f.chainId} is not accepted`);
  if (f.expirationTime && f.expirationTime.getTime() <= now.getTime()) throw new ApiError("invalid_request", "Message expired");
  if (f.notBefore && f.notBefore.getTime() > now.getTime()) throw new ApiError("invalid_request", "Message is not valid yet");
  if (f.issuedAt && f.issuedAt.getTime() > now.getTime() + 5 * 60_000) throw new ApiError("invalid_request", "Message issued in the future");

  const address = getAddress(f.address);
  let kind: "eoa" | "1271" | "6492" | null = null;
  const recovered = await recoverMessageAddress({ message: c.message, signature: c.signature }).catch(() => null);
  if (recovered && getAddress(recovered) === address) kind = "eoa";
  else {
    const client = c.clientFor?.(f.chainId);
    if (client) {
      // viem's verifyMessage handles 1271 (deployed) and 6492 (counterfactual) through the universal validator
      const ok = await client.verifyMessage({ address, message: c.message, signature: c.signature }).catch(() => false);
      if (ok) kind = c.signature.endsWith("6492649264926492649264926492649264926492649264926492649264926492") ? "6492" : "1271";
    }
  }
  if (!kind) throw new ApiError("unauthenticated", "Signature does not match the address");
  // nonce last: a bad signature must not burn someone else's nonce
  if (!(await consumeNonce(q, f.nonce))) throw new ApiError("unauthenticated", "Nonce expired or already used");
  return { address, chainId: f.chainId, walletKind: kind };
}
