// Sign-In with Ethereum against the API's nonce. The domain and chain must be ones the API allows
// (SIWE_DOMAINS, ALLOWED_CHAIN_IDS), which /api/auth/nonce returns.
import { createSiweMessage } from "viem/siwe";
import type { Hex } from "viem";
import { get, post } from "./api/client";
import type { Nonce, VerifyResult } from "./api/types";

export class SiweSetupError extends Error {}

export async function buildSiwe(address: Hex, walletChainId: number | undefined, statement = "Sign in to Hollow. This costs nothing and sends no transaction.") {
  const n = await get<Nonce>("/api/auth/nonce");
  const domain = window.location.host;
  if (!n.domains.includes(domain)) throw new SiweSetupError(`This site (${domain}) isn't in the API's SIWE_DOMAINS (${n.domains.join(", ") || "none"}).`);
  const chainId = walletChainId && n.chainIds.includes(walletChainId) ? walletChainId : n.chainIds[0];
  if (!chainId) throw new SiweSetupError("The API allows no chain ids for sign-in.");
  return createSiweMessage({ address, chainId, domain, nonce: n.nonce, uri: window.location.origin, version: "1", statement, issuedAt: new Date(), expirationTime: new Date(Date.now() + 10 * 60_000) });
}

export async function signIn(address: Hex, chainId: number | undefined, sign: (message: string) => Promise<Hex>) {
  const message = await buildSiwe(address, chainId);
  const signature = await sign(message);
  return post<VerifyResult>("/api/auth/verify", { message, signature });
}

export async function linkWallet(address: Hex, chainId: number | undefined, sign: (message: string) => Promise<Hex>) {
  const message = await buildSiwe(address, chainId, "Link this wallet to my Hollow account.");
  const signature = await sign(message);
  return post<{ linked: Hex }>("/api/auth/wallets/link", { message, signature });
}
