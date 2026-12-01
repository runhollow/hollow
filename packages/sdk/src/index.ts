// @hollow/sdk: a small client for the Hollow gateway with the parts that let you trust it less:
//   - receipts on every call, and Merkle proofs you verify yourself against the root anchored on-chain
//   - Sealed chat: verify the enclave attestation, encrypt locally, verify the enclave-signed usage
import { recoverMessageAddress, type Hex, type PublicClient } from "viem";
import { receiptAnchorAbi, receiptLeaf, verifyProof, type ReceiptFields } from "@hollow/chain";
import { attestationDigest, openWithKey, sealRequest, usageDigest } from "@hollow/shared/sealed-crypto"; // browser-safe subpath: the package root pulls in node:crypto

export type HollowOptions = { baseUrl: string; apiKey?: string; fetch?: typeof fetch; headers?: Record<string, string> };
export type Receipt = { call_id: string; cost_micro: string; status: string; receipt: ReceiptFields | null; leaf: Hex | null };
export type ChatMessage = { role: "system" | "user" | "assistant" | "tool"; content: unknown };
export type Attestation = { providerId: string; measurement: Hex; enclavePublicKey: string; enclaveSigner: Hex; issuedAt: number; vendorSignature: Hex };

export class HollowError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly body?: unknown) { super(message); }
}

export class Hollow {
  private f: typeof fetch;
  constructor(private o: HollowOptions) { this.f = o.fetch ?? fetch; }

  private async req<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await this.f(this.o.baseUrl.replace(/\/$/, "") + path, {
      method,
      headers: { "content-type": "application/json", ...(this.o.apiKey ? { authorization: `Bearer ${this.o.apiKey}` } : {}), ...this.o.headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: { code?: string; message?: string } | string };
      const e = typeof j.error === "object" ? j.error : { code: "http_error", message: String(j.error ?? r.statusText) };
      throw new HollowError(r.status, e?.code ?? "http_error", e?.message ?? r.statusText, j);
    }
    return (await r.json()) as T;
  }

  models() { return this.req<{ data: { id: string; hollow: Record<string, unknown> }[] }>("GET", "/v1/models"); }

  async chat(body: { model: string; messages: ChatMessage[]; max_tokens?: number; [k: string]: unknown }) {
    const r = await this.req<{ choices: { message: { content: string | null } }[]; usage?: unknown; hollow: Receipt }>("POST", "/v1/chat/completions", { ...body, stream: false });
    return { text: r.choices[0]?.message.content ?? "", raw: r, receipt: r.hollow };
  }

  /** Stream text deltas; the receipt arrives at the end (from the `: receipt` SSE comment). */
  async *chatStream(body: { model: string; messages: ChatMessage[]; max_tokens?: number; [k: string]: unknown }): AsyncGenerator<{ type: "text"; text: string } | { type: "receipt"; receipt: Receipt } | { type: "error"; message: string }> {
    const r = await this.f(this.o.baseUrl.replace(/\/$/, "") + "/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", ...(this.o.apiKey ? { authorization: `Bearer ${this.o.apiKey}` } : {}), ...this.o.headers },
      body: JSON.stringify({ ...body, stream: true }),
    });
    if (!r.ok || !r.body) {
      const j = (await r.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
      throw new HollowError(r.status, j.error?.code ?? "http_error", j.error?.message ?? r.statusText, j);
    }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for (const line of block.split("\n")) {
          const rc = parseReceiptComment(line);
          if (rc) { yield { type: "receipt", receipt: rc }; continue; }
          if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
          const j = JSON.parse(line.slice(6)) as { choices?: { delta?: { content?: string } }[]; error?: { message: string } };
          if (j.error) yield { type: "error", message: j.error.message };
          const t = j.choices?.[0]?.delta?.content;
          if (t) yield { type: "text", text: t };
        }
      }
    }
  }

  /** The receipt and its Merkle proof (available once the call's epoch is closed). */
  proof(callId: string) {
    return this.req<{ epoch: string; fields: ReceiptFields; leaf: Hex; proof: Hex[] | null; root: Hex | null; epoch_status: string; anchor_tx: string | null }>("GET", `/api/receipts/${callId}`);
  }

  attestation(model: string) { return this.req<{ attestation: Attestation }>("GET", `/v1/sealed/attestation?model=${encodeURIComponent(model)}`); }

  /**
   * End-to-end encrypted chat. Verifies the attestation against YOUR trust settings (not the server's), encrypts
   * to the enclave key, decrypts the reply locally and checks the enclave's signature on the usage you pay for.
   */
  async sealedChat(model: string, messages: ChatMessage[], trust: { vendors: Hex[]; measurements: Hex[] }, maxTokens = 1024) {
    const { attestation: a } = await this.attestation(model);
    const bad = await verifyAttestation(a, trust);
    if (bad) throw new HollowError(0, "attestation_failed", bad);
    const { sealed, key } = await sealRequest(a.enclavePublicKey, JSON.stringify({ messages, max_tokens: maxTokens }));
    const r = await this.req<{ sealed: { iv: string; ct: string }; usage: { prompt_tokens: number; completion_tokens: number }; usage_signature: Hex; enclave_signer: Hex; hollow: Receipt }>(
      "POST", "/v1/sealed/chat/completions", { model, sealed, max_tokens: maxTokens });
    const signer = await recoverMessageAddress({ message: { raw: usageDigest(r.usage, r.sealed.ct) }, signature: r.usage_signature });
    if (signer !== a.enclaveSigner) throw new HollowError(0, "usage_signature_invalid", "usage was not signed by the attested enclave");
    const message = JSON.parse(await openWithKey(key, r.sealed)) as { role: string; content: string };
    return { message, usage: r.usage, receipt: r.hollow };
  }
}

export function parseReceiptComment(line: string): Receipt | null {
  if (!line.startsWith(": receipt ")) return null;
  try { return JSON.parse(line.slice(10)) as Receipt; } catch { return null; }
}

/** Check a receipt yourself: its fields hash to the leaf, the proof leads to the root, and (optionally) the root is the one anchored on-chain. */
export async function verifyReceipt(p: { fields: ReceiptFields; leaf: Hex; proof: Hex[]; root: Hex; epoch: string }, chain?: { client: Pick<PublicClient, "readContract">; anchor: Hex }) {
  if (receiptLeaf(p.fields) !== p.leaf) return { ok: false, reason: "fields do not match the leaf" };
  if (!verifyProof(p.leaf, p.proof, p.root)) return { ok: false, reason: "proof does not lead to the root" };
  if (chain) {
    const onchain = (await chain.client.readContract({ address: chain.anchor, abi: receiptAnchorAbi, functionName: "rootOf", args: [BigInt(p.epoch)] })) as Hex;
    if (onchain.toLowerCase() !== p.root.toLowerCase()) return { ok: false, reason: "root is not the one anchored on-chain" };
  }
  return { ok: true as const };
}

export async function verifyAttestation(a: Attestation, trust: { vendors: Hex[]; measurements: Hex[] }, maxAgeSec = 24 * 3600) {
  const vendor = await recoverMessageAddress({ message: { raw: attestationDigest(a) }, signature: a.vendorSignature }).catch(() => null);
  if (!vendor || !trust.vendors.map((v) => v.toLowerCase()).includes(vendor.toLowerCase())) return "attestation is not signed by a trusted vendor";
  if (!trust.measurements.map((m) => m.toLowerCase()).includes(a.measurement.toLowerCase())) return "enclave measurement is not trusted";
  if (Math.floor(Date.now() / 1000) - a.issuedAt > maxAgeSec) return "attestation is too old";
  return null;
}
