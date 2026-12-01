# Hollow architecture

Hollow is a privacy-first AI gateway paid in crypto. A user signs in with a wallet, deposits stablecoins (or the
HOLLOW token), and calls chat, embedding and media models through one OpenAI- and Anthropic-compatible API. The
gateway strips identity from every request, bills each call exactly, and publishes a Merkle root of every
charge on-chain so users can verify their bills.

## Processes

| Process | Holds keys? | Inbound traffic | Job |
|---|---|---|---|
| `apps/api` | no (only the HD **xpub**) | public HTTP | Auth, keys, gateway, billing holds/settlements, admin |
| `apps/worker` | no | none | Media jobs, webhooks, epoch building, maintenance |
| `apps/indexer` | no | none | Reads chains: deposits, stakes, withdrawals, anchors, reward claims; handles reorgs |
| `apps/signer` | **yes** | none | Signs withdrawal vouchers, posts roots, settles x402, sweeps HD addresses |

They share one Postgres. Communication is only through tables and the Postgres job queue
(`packages/queue`, `FOR UPDATE SKIP LOCKED`). That queue also replaces Redis. `npm run dev` runs everything in
one process on embedded Postgres (PGlite) for local work.

```
client ──HTTP──> api ──holds/settles──> ledger (Postgres) <── indexer <── chain RPC
                  │                          ▲   ▲
                  ├──routes──> model hosts   │   └── worker (media, webhooks, epochs)
                  └──enqueue──> queue_jobs ──┴──> signer ──tx──> chain
```

## Packages

- `shared`: money (bigint micro-USD), errors, config (zod), logging with redaction, metrics, sealed-tier crypto.
- `db`: driver abstraction (PGlite for dev/test, `pg` for production) and raw SQL migrations.
- `ledger`: double-entry ledger, call billing (hold → settle) and accounts.
- `auth`: SIWE (EOA, EIP-1271 and EIP-6492 wallets), sessions, API keys (HMAC with a pepper), RBAC.
- `pricing`: the versioned model catalog and cost math, using tiktoken to estimate held tokens.
- `providers`: host adapters (Anthropic SDK, OpenAI-compatible, kie.ai, mocks, mock TEE), plus a router with fallback and a circuit breaker.
- `chain`: ABIs, Merkle trees (OpenZeppelin-compatible), HD derivation, TWAB, EIP-712 vouchers, x402, the oracle, and the chain reader (viem or in-memory fake).
- `queue`: the durable job queue.
- `sdk`: the client, which verifies receipts and attestations itself.

## Money

- **Units.** All amounts are integer micro-USD in `bigint` (`1 USD = 1_000_000n`). No floats touch a balance.
- **Ledger.** Every movement is one `ledger_txns` row whose `ledger_entries` legs sum to zero. Balances are
  materialized on `ledger_accounts`, inside the same transaction, with `CHECK (balance >= 0)`. Only a few
  platform accounts may go negative, because they stand for the outside world or for platform expense:
  `external`, `promo`, `rewards_pool`, `overage`, `reorg_loss` and `trial_cost`.
- **Idempotency.** Every transaction carries an idempotency key, such as `dep:<chain>:<tx>:<log>`, `settle:<call>` or
  `reward:<chain>:<epoch>:<addr>`. Replays are no-ops.
- **Buckets per account:** `available`, `held` (open calls) and `withdrawals_pending`.

### A call's life (`apps/api/src/chat.ts`)

1. **Estimate.** Input tokens are counted with a real BPE tokenizer (chars/4 would under-hold for code and CJK).
   The estimate gets a margin (`HOLD_MARGIN_BPS`), and the full `max_tokens` output allowance is added.
2. **Hold.** The worst case moves from `available` to `held`, under row locks. A key's spend cap counts
   `spent + reserved` (open holds). Parallel requests therefore can't overshoot the cap, which they could in the
   original design this is based on.
3. **Route.** The model's routes are tried in order, and fallback happens only before the first byte. Each
   `(adapter, model)` pair has a circuit breaker, and each adapter has a concurrency limit.
4. **Relay.** Chunks are rewritten (`cleanChunk`) to remove host fingerprints. The upstream body is built from an
   allow-list, so `user`, `metadata`, `store` and similar fields never leave the gateway.
5. **Settle.** The cost comes from the host's reported usage.
   - Usage above the hold is taken from `available`. Whatever can't be covered goes to `platform:overage` and is metered.
   - The hold, the charge and the receipt are written in one transaction. Settling twice is a no-op.
6. **Failure modes:**
   - The host fails before the first byte: the charge is 0.
   - The stream breaks mid-way: the user pays for what was delivered, counted locally.
   - The client disconnects: the upstream call is aborted and the user pays for what was produced.
   - A crashed process: the worker releases holds older than twice the longest allowed request.

### Receipts and epochs

- Each settled call writes a receipt leaf. The fields are call hash, account HMAC, model, price version, token
  counts, units, cost and epoch. There is no prompt, no reply, no IP and no address.
- `apps/worker/src/epochs.ts` builds an OpenZeppelin `StandardMerkleTree` per epoch, and the signer anchors the root
  on `ReceiptAnchor`.
- `GET /api/receipts/:callId` returns the proof. The SDK's `verifyReceipt` checks fields → leaf → proof → root →
  on-chain root, without trusting the API.

### Deposits (`apps/indexer`)

- **Vault path:** `DepositVault.deposit(token, amount, accountRef)`, where `accountRef` is the account's UUID left-padded to 32 bytes.
- **HD path:** a plain transfer to the account's own address, derived from an xpub. The API can show addresses but can never sign for them.
- **Indexing:**
  - Only blocks at least `confirmations` deep are indexed.
  - Each chunk is one transaction, and the last block hash is checkpointed.
  - If a stored hash stops matching, the indexer walks checkpoints back to the fork. It reverses the orphaned
    deposits. Any part already spent is booked to `reorg_loss`, and the account is frozen.
- **Unmatched transfers** go to `unknown_inflows` for an operator to assign: transfers straight to the vault,
  unknown tokens, or unknown account refs.
- **Token pricing:**
  - HOLLOW deposits are priced by a fixed operator price or a Uniswap v3 TWAP.
  - Deposits above `TOKEN_REVIEW_USD`, or with no price, wait for review.

### Withdrawals

1. **API.** It books `available → withdrawals_pending` and stores the voucher terms: a random 256-bit nonce, a
   24-hour deadline, and the recipient, which must be a wallet linked to the account.
2. **Signer.** It signs an EIP-712 `Withdrawal` with the domain "Static Withdrawals" v1.
3. **On-chain.** The user, or any relayer, calls `WithdrawalGateway.withdraw`. The gateway enforces signer,
   nonce, deadline and daily limits.
4. **Indexer.** It sees `Withdrawn` and completes the withdrawal. Vouchers that expire unused (deadline plus one
   hour, with `usedNonce` checked when an RPC is available) are returned to `available` by the signer.

### Staking and rewards

- **Discount.** `StakingTiers` gives a usage discount (bps) by staked amount. The API reads `discountBpsOf` and
  caches it for 5 minutes. The discount applies to both the hold and the charge.
- **Rewards.** Each epoch, a fixed USD credit pool is split by the **time-weighted average** stake over the
  epoch, so staking right before a snapshot earns almost nothing. Addresses below the minimum stake get nothing,
  and any single address is capped at `REWARDS_MAX_SHARE_BPS`.
- **Claiming.** The root is posted to `RewardsDistributor`. Users claim on-chain with a proof, and the indexer
  credits the claimed amount to the ledger.

### x402

A client with no account sends `X-PAYMENT`, a base64 EIP-3009 `transferWithAuthorization`.

1. The API checks the signature, recipient, amount and validity window, and records the nonce (replays are refused).
2. It credits the payer wallet's account, which is created on first use, and serves the call.
3. The signer submits the authorization on-chain. If it reverts, the credit is reversed.
4. Leftover credit stays on the account. The payer can sign in with the same wallet to see or withdraw it.

## Privacy model

- **Anonymized tier (default).**
  - Hosts see a pooled key and the request content, and nothing that identifies the user.
  - Logs redact secrets.
  - IPs are only stored as a daily-salted HMAC, and only for trial abuse limits.
  - `/v1/outgoing` shows the exact upstream request.
- **Sealed tier.**
  - The client verifies the enclave's vendor-signed attestation, which binds the measurement to the enclave key and signer.
  - It encrypts with X25519 + HKDF-SHA256 + AES-256-GCM.
  - The gateway relays ciphertext only.
  - Billing uses usage signed by the attested enclave key over the exact reply ciphertext.
  - The bundled TEE is a **mock** with a fixed test vendor key. Real TDX/SEV/NVIDIA-CC hosts implement `SealedAdapter`.

## Deviations from the original prompt

These are deliberate, and are explained in the README:

- PGlite instead of a dev Postgres.
- A Postgres queue and Postgres rate limits instead of Redis/BullMQ.
- Hardhat 3 instead of Foundry.
- Raw SQL migrations instead of Drizzle.
- npm workspaces instead of pnpm.
