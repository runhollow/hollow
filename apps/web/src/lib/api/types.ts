// Response shapes. docs/openapi.json describes request bodies only (its responses are untyped), so these
// types are written from the real responses recorded by scripts/fixtures.ts (src/lib/api/fixtures.json).
// BACKEND-REQUESTS.md asks for response schemas so this file can be generated instead.
import type { Hex } from "viem";
import type { ApiMoney } from "../money";

export type ApiErrorBody = { error: { message: string; type: string; code: string; param?: string } };
export type List<T> = { data: T[] };

export type Nonce = { nonce: string; domains: string[]; chainIds: number[] };
export type VerifyResult = { account: { id: string; address: Hex; wallet_kind: string } };

export type Me = {
  id: string; kind: "user" | "org"; name: string | null; frozen: boolean; acting_as: string | null; created_at?: string;
  wallets: { address: Hex; kind: string; verified_at: string }[];
  orgs: { id: string; name: string; role: Role }[];
  admin_role: "superadmin" | "operator" | "reviewer" | null;
  deposit: { account_ref: Hex; vaults: { chain_id: number; name: string; vault: Hex; tokens: { symbol: string; address: Hex; decimals: number }[] }[]; address: Hex | null };
};
export type Role = "owner" | "admin" | "developer" | "billing" | "viewer";

export type Balance = { available: ApiMoney; held: ApiMoney; withdrawing: ApiMoney; discount_bps: number };
export type LedgerRow = { id: string; kind: string; bucket: string; amount: ApiMoney; at: string; meta: Record<string, unknown> | null };
export type Ledger = List<LedgerRow> & { next: string | null };
export type Session = { id: string; created_at: string; expires_at: string; current: boolean };
export type PromoCode = { id: string; hint: string; amount: ApiMoney; max_uses: number; uses: number; expires_at: string | null; note: string | null; created_by: string; disabled_at: string | null; created_at: string; state: "active" | "expired" | "used up" | "disabled" };
export type UsageRow = { day: string; model: string; calls: number; cost: ApiMoney; list_cost: ApiMoney | null; tokens_in: string; tokens_out: string; units: string };

export type ReceiptFields = { callId: Hex; accountHash: Hex; model: string; priceVersion: number; tokIn: string; tokOut: string; units: string; costMicro: string; epoch: string };
export type Activity = {
  id: string; model_id: string; kind: string; source: string; status: string; tok_in: string; tok_out: string; units: string;
  cost_micro: string; list_cost_micro: string | null; discount_bps: number; epoch: string; created_at: string; key_name: string | null; leaf: Hex | null;
  held_micro?: string; provider?: string | null; settled_at?: string | null;
};
export type ReceiptProof = {
  call_id: string; epoch: string; fields: ReceiptFields; leaf: Hex; proof: Hex[] | null; root: Hex | null;
  epoch_status: "open" | "built" | "anchored" | string; anchor_tx: string | null;
};
export type CallReceipt = { call_id: string; cost_micro: string; status: string; receipt: ReceiptFields | null; leaf: Hex | null };

export type ApiKey = {
  id: string; name: string; prefix: string; scopes: string[]; models: string[]; cap: ApiMoney | null; spent: ApiMoney; reserved: ApiMoney;
  rate_limit_rpm: number | null; expires_at: string | null; revoked_at: string | null; last_used_at: string | null; created_at: string;
};
export type NewKey = { id: string; key: string; prefix: string; note: string };

export type ModelPrice = { input_per_1m?: number; output_per_1m?: number; per_unit?: number };
export type Model = {
  id: string; object: "model"; owned_by: string;
  hollow: {
    name: string; kind: "chat" | "embedding" | "image" | "video" | "audio"; tier: "anonymized" | "sealed"; context: number | null;
    vision: boolean; tools: boolean; free_trial: boolean; unit: string | null; price_version: number; price: ModelPrice;
    list_price: ModelPrice | null; list_source: string | null; available: boolean;
  };
};

export type Status = {
  build: string;
  models: { id: string; available: boolean; hosts: { adapter: string; configured: boolean; circuit_open: boolean }[] }[];
  chains: { chain_id: number; stream: string; block: string }[];
  last_epoch: { id: string; status: string; receipts_root: Hex | null; anchor_tx: string | null } | null;
  queues: { queue: string; status: string; count: number }[];
  x402?: { enabled: boolean; chain_id: number };
};

export type Outgoing = {
  model: string; host_adapter: string;
  request: { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> };
  dropped_fields: string[]; not_sent: string[];
};

export type TrialChallenge = { id: string; salt: string; bits: number; algorithm: string };
export type TrialStatus = { enabled: boolean; started: boolean; chat_per_day: number; media_per_day: number; chat_left: number; media_left: number; shared_budget: { total: ApiMoney; used: ApiMoney }; resets_at: string };

export type Withdrawal = {
  id: string; status: "signing" | "ready" | "submitted" | "completed" | "expired" | "refunded" | string; amount: ApiMoney; chain_id: number; to: Hex;
  tx_hash: string | null; created_at: string;
  voucher: { domain: unknown; types: unknown; message: Record<string, string>; signature: Hex; tx: { to: Hex; data: Hex } } | null;
};
export type NewWithdrawal = { id: string; status: string; amount: ApiMoney; to: Hex; chain_id: number; token: string; expires_at: string };

export type Epoch = {
  id: string; starts_at: string; ends_at: string; receipts_root: Hex; receipts_count: number; anchor_tx: string | null;
  rewards_root: Hex | null; rewards_total: ApiMoney | null; rewards_tx: string | null; status: string;
};
export type Epochs = List<Epoch> & { anchor_contract: { chain_id: number; address: Hex } | null };
export type Reward = {
  epoch: string; address: Hex; amount: ApiMoney; proof: Hex[]; root: Hex; posted: boolean; claimed: boolean;
  claim_tx: { chain_id: number; to: Hex; data: Hex } | null;
};

export type MediaJobCreated = { id: string; call_id?: string; status: string; held: ApiMoney; poll_url: string; events_url: string };
export type MediaJob = {
  id: string; model: string; kind: string; status: "queued" | "running" | "succeeded" | "failed" | string; progress: number; error: string | null;
  created_at: string; content_url: string | null; content_expires_at: string | null;
};

export type Org = { id: string; name: string; role: Role; created_at?: string };
export type Member = { account_id: string; role: Role; created_at: string; address: Hex };

export type Webhook = { id: string; url: string; events: string[]; created_at?: string };
export type Webhooks = List<Webhook> & { job_webhook_secret: string; events: string[] };
export type NewWebhook = Webhook & { secret: string };

export type Attestation = { providerId: string; measurement: Hex; enclavePublicKey: string; enclaveSigner: Hex; issuedAt: number; vendorSignature: Hex };
export type AttestationResponse = { attestation: Attestation; trusted: { vendors: Hex[]; measurements: Hex[] }; how_to_verify: string };

export type AdminOverview = {
  ledger: { ok: boolean; unbalanced: number; drift: number; negative: number };
  platform: Record<"revenue" | "overage_absorbed" | "reorg_loss" | "promo_given" | "rewards_paid", ApiMoney>;
  review: { deposits: number; inflows: number }; dead_jobs: number; open_holds: number;
};
export type AuditRow = { id: string; actor: string; action: string; target: string | null; before: unknown; after: unknown; at: string };
export type AdminDeposit = { id: string; account_id: string | null; chain_id: number; tx_hash: string; token: Hex; amount_raw: string; status: string; usd?: ApiMoney | null; created_at: string; [k: string]: unknown };
export type Inflow = { id: string; chain_id: number; tx_hash: string; token: Hex; amount_raw: string; from_address?: Hex; reason?: string; created_at: string; [k: string]: unknown };
export type DeadJob = { id: string; kind: string; attempts: number; last_error: string | null; created_at: string; [k: string]: unknown };
