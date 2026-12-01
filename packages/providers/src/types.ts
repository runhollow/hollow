// What every model host adapter implements. Chat adapters always answer in OpenAI chat-completions format
// (JSON, or SSE when body.stream), so the gateway handles every host the same way.
export type Msg = { role: string; content: unknown; name?: string; tool_calls?: unknown; tool_call_id?: string };
export type UpstreamBody = {
  messages: Msg[];
  max_tokens: number;
  stream: boolean;
  temperature?: number;
  top_p?: number;
  stop?: string | string[];
  tools?: unknown[];
  tool_choice?: unknown;
  response_format?: unknown;
  seed?: number;
  presence_penalty?: number;
  frequency_penalty?: number;
};
export type RouteOpts = Record<string, string>;
export type Outgoing = { url: string; method: "POST"; headers: Record<string, string>; body: unknown };

export interface ChatAdapter {
  readonly name: string;
  configured(): boolean;
  chat(model: string, opts: RouteOpts, body: UpstreamBody, signal: AbortSignal): Promise<Response>;
  /** The exact request chat() would send (pooled key masked). Powers /v1/outgoing. */
  preview(model: string, opts: RouteOpts, body: UpstreamBody): Outgoing;
  embeddings?(model: string, input: string[], signal: AbortSignal): Promise<{ vectors: number[][]; tokens: number }>;
  health?(): Promise<boolean>;
}

export type MediaKind = "image" | "video" | "audio";
export interface MediaAdapter {
  readonly name: string;
  configured(): boolean;
  generate(model: string, kind: MediaKind, prompt: string, units: number, onProgress: (pct: number) => void, signal: AbortSignal): Promise<{ file: Buffer; mime: string }>;
  /** false when the host balance can't pay for this job (checked before anything is held). */
  affords?(model: string, units: number): boolean;
  refreshBalance?(): Promise<void>;
}

export type Attestation = {
  providerId: string;
  measurement: `0x${string}`;
  enclavePublicKey: string;   // X25519, base64
  enclaveSigner: `0x${string}`; // the enclave key that signs usage; bound into the vendor-signed report
  issuedAt: number;
  vendorSignature: `0x${string}`; // over the report, by the hardware vendor's key (mock: a test key)
};
export type SealedUsage = { prompt_tokens: number; completion_tokens: number };
export interface SealedAdapter {
  readonly name: string;
  attestation(model: string): Promise<Attestation>;
  /** Relays ciphertext only. Returns the sealed reply and usage signed by the enclave. */
  chat(model: string, sealed: { epk: string; iv: string; ct: string }, signal: AbortSignal): Promise<{ sealed: { iv: string; ct: string }; usage: SealedUsage; usageSignature: `0x${string}`; enclaveSigner: `0x${string}` }>;
}
