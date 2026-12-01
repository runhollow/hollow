// Deposit addresses. The API holds only the account-level xpub (m/44'/60'/0'/0) and derives child addresses
// from it: it can show every user their address but cannot move a single token. Only apps/signer sees the seed.
import { HDKey } from "@scure/bip32";
import { mnemonicToSeedSync } from "@scure/bip39";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { bytesToHex, getAddress, type Hex } from "viem";
import { publicKeyToAddress } from "viem/accounts";

const ACCOUNT_PATH = "m/44'/60'/0'/0";

export function xpubFromMnemonic(mnemonic: string): string {
  return HDKey.fromMasterSeed(mnemonicToSeedSync(mnemonic)).derive(ACCOUNT_PATH).publicExtendedKey;
}

export function depositAddressFromXpub(xpub: string, index: number | bigint): Hex {
  const child = HDKey.fromExtendedKey(xpub).deriveChild(Number(index));
  if (!child.publicKey) throw new Error("xpub derivation failed");
  const uncompressed = secp256k1.Point.fromBytes(child.publicKey).toBytes(false);
  return getAddress(publicKeyToAddress(bytesToHex(uncompressed)));
}

/** Signer service only. */
export function depositPrivateKey(mnemonic: string, index: number | bigint): Hex {
  const child = HDKey.fromMasterSeed(mnemonicToSeedSync(mnemonic)).derive(`${ACCOUNT_PATH}/${Number(index)}`);
  if (!child.privateKey) throw new Error("derivation failed");
  return bytesToHex(child.privateKey);
}
