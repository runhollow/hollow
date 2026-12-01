// End-to-end encryption for the Sealed tier, WebCrypto only (works in browsers and Node 22+).
// Client: ephemeral X25519 key → ECDH with the enclave's attested public key → HKDF-SHA256 → AES-256-GCM.
// The gateway only ever relays the ciphertext; it cannot read requests or replies.
import { encodeAbiParameters, keccak256, parseAbiParameters, toHex } from "viem";

const subtle = globalThis.crypto.subtle;
const INFO = new TextEncoder().encode("hollow-sealed-v1");

export type Sealed = { epk: string; iv: string; ct: string };
const b64 = (u: ArrayBuffer | Uint8Array) => Buffer.from(u instanceof Uint8Array ? u : new Uint8Array(u)).toString("base64");
const unb64 = (s: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(s, "base64"));

async function deriveAesKey(priv: CryptoKey, peerPubRaw: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>) {
  const peer = await subtle.importKey("raw", peerPubRaw, { name: "X25519" }, true, []);
  const bits = await subtle.deriveBits({ name: "X25519", public: peer }, priv, 256);
  const ikm = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: INFO }, ikm, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function generateEnclaveKeyPair() {
  const kp = (await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = new Uint8Array(await subtle.exportKey("raw", kp.publicKey));
  return { publicKey: b64(pub), privateKey: kp.privateKey };
}

const salt = (epk: Uint8Array, pub: Uint8Array) => {
  const s = new Uint8Array(epk.length + pub.length);
  s.set(epk);
  s.set(pub, epk.length);
  return s;
};

/** Client side: encrypt a request for the enclave. Returns the sealed body and the key to open the reply. */
export async function sealRequest(enclavePublicKey: string, plaintext: string) {
  const pub = unb64(enclavePublicKey);
  const eph = (await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
  const epk = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const key = await deriveAesKey(eph.privateKey, pub, salt(epk, pub));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  return { sealed: { epk: b64(epk), iv: b64(iv), ct: b64(ct) } satisfies Sealed, key };
}

/** Enclave side: decrypt a request. Returns the plaintext and the key to seal the reply with. */
export async function openRequest(privateKey: CryptoKey, enclavePublicKey: string, s: Sealed) {
  const epk = unb64(s.epk);
  const key = await deriveAesKey(privateKey, epk, salt(epk, unb64(enclavePublicKey)));
  const pt = await subtle.decrypt({ name: "AES-GCM", iv: unb64(s.iv) }, key, unb64(s.ct));
  return { plaintext: new TextDecoder().decode(pt), key };
}

/** What the hardware vendor signs in an attestation report (mock vendor in dev). */
export function attestationDigest(r: { providerId: string; measurement: `0x${string}`; enclavePublicKey: string; enclaveSigner: `0x${string}`; issuedAt: number }) {
  return keccak256(encodeAbiParameters(parseAbiParameters("string, bytes32, string, address, uint256"), [r.providerId, r.measurement, r.enclavePublicKey, r.enclaveSigner, BigInt(r.issuedAt)]));
}
/** What the enclave signs about a call's usage, bound to the exact reply ciphertext. */
export function usageDigest(u: { prompt_tokens: number; completion_tokens: number }, replyCt: string) {
  return keccak256(encodeAbiParameters(parseAbiParameters("uint256, uint256, bytes32"), [BigInt(u.prompt_tokens), BigInt(u.completion_tokens), keccak256(toHex(replyCt))]));
}

export async function sealWithKey(key: CryptoKey, plaintext: string) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plaintext));
  return { iv: b64(iv), ct: b64(ct) };
}
export async function openWithKey(key: CryptoKey, s: { iv: string; ct: string }) {
  return new TextDecoder().decode(await subtle.decrypt({ name: "AES-GCM", iv: unb64(s.iv) }, key, unb64(s.ct)));
}
