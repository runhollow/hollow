// Mock TEE provider for the Sealed tier. It behaves like a real enclave from the gateway's point of view:
// it publishes a vendor-signed attestation (measurement + enclave key), decrypts requests only inside itself,
// and returns an encrypted reply plus usage signed by the enclave. Real TDX/SEV/NVIDIA-CC hosts plug in here.
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type { Hex } from "viem";
import { attestationDigest, generateEnclaveKeyPair, openRequest, sealWithKey, usageDigest } from "@hollow/shared";
import type { Attestation, SealedAdapter } from "../types";

export class MockTee implements SealedAdapter {
  readonly name = "sealed";
  private keys: Awaited<ReturnType<typeof generateEnclaveKeyPair>> | null = null;
  private enclave: PrivateKeyAccount = privateKeyToAccount(generatePrivateKey());
  private vendor: PrivateKeyAccount;
  constructor(vendorKey: Hex, readonly measurement: Hex, readonly providerId = "mock-tee") {
    this.vendor = privateKeyToAccount(vendorKey);
  }
  get vendorAddress() { return this.vendor.address; }
  private async k() { return (this.keys ??= await generateEnclaveKeyPair()); }

  async attestation(): Promise<Attestation> {
    const { publicKey } = await this.k();
    const report = { providerId: this.providerId, measurement: this.measurement, enclavePublicKey: publicKey, enclaveSigner: this.enclave.address, issuedAt: Math.floor(Date.now() / 1000) };
    return { ...report, vendorSignature: await this.vendor.signMessage({ message: { raw: attestationDigest(report) } }) };
  }

  async chat(_model: string, sealed: { epk: string; iv: string; ct: string }) {
    const { privateKey, publicKey } = await this.k();
    const { plaintext, key } = await openRequest(privateKey, publicKey, sealed);
    const req = JSON.parse(plaintext) as { messages: { role: string; content: string }[]; max_tokens?: number };
    const last = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const answer = `sealed echo: ${last}`;
    const usage = { prompt_tokens: Math.ceil(plaintext.length / 4), completion_tokens: answer.split(/\s+/).length };
    const reply = await sealWithKey(key, JSON.stringify({ role: "assistant", content: answer }));
    const usageSignature = await this.enclave.signMessage({ message: { raw: usageDigest(usage, reply.ct) } });
    return { sealed: reply, usage, usageSignature, enclaveSigner: this.enclave.address };
  }
}
