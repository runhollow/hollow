# Threat model

**Assets:** user balances, the platform treasury, the signer key, prompt and reply content, and the users' identities.

**Trust boundaries:**
- the public internet ↔ the API;
- the API ↔ the model hosts;
- the platform processes ↔ the signer;
- the platform ↔ the chain.

| # | Threat | Mitigation | Where |
|---|---|---|---|
| 1 | Stolen API database dump | API keys are stored as HMAC-SHA256 with a pepper the database doesn't hold. Session tokens are stored as SHA-256. There are no private keys in the DB. | `packages/auth/src/keys.ts`, `sessions.ts` |
| 2 | API host compromise drains funds | The API has only the HD **xpub**. Withdrawals need a voucher from the signer, which runs as a separate process with no inbound ports. The gateway contract enforces per-day global and per-account limits. | `apps/signer`, `WithdrawalGateway.sol` |
| 3 | Signer key compromise | Exposure is capped by the gateway's daily limits. The owner can rotate the signer (`SignerUpdated`). Sweeps from the vault are timelocked and cancellable (`SweepQueued`). A KMS key interface is provided. | contracts, `KmsKey` |
| 4 | Parallel requests overspend a capped key | The cap counts open holds (`reserved_micro`) under `FOR UPDATE`. A test runs 200 parallel holds against a $1 cap. | `packages/ledger/src/billing.ts` |
| 5 | Under-holding (cheap hold, expensive answer) | Holds use a real tokenizer plus a margin, plus the full `max_tokens`. Anything over the hold comes from the available balance; the rest is metered `overage`. | `packages/pricing/src/cost.ts` |
| 6 | Double credit of a deposit | There is a UNIQUE key on (chain, tx, log) and an idempotency key on the ledger transaction. The indexer can replay ranges safely. | indexer, ledger |
| 7 | Chain reorg credits money that vanished | Only blocks at least `confirmations` deep are credited, and checkpoints detect deeper reorgs. Orphaned credits are reversed, the spent part is booked as `reorg_loss`, and the account is frozen. | `apps/indexer/src/indexer.ts` |
| 8 | Token price manipulation (thin pool) | Deposits use a TWAP, not the spot price. Unpriced or large token deposits wait for manual review. | `packages/chain/src/oracle.ts` |
| 9 | Withdrawal voucher replay or cross-chain replay | The EIP-712 domain binds the chain id and contract. Nonces are random 256-bit values and single use on-chain. Deadlines are enforced. Contract tests cover tampering with each field. | contracts, `voucher.ts` |
| 10 | Withdrawing to an attacker's address after session theft | Payouts go only to wallets the account has proven control of with SIWE. Linking a new wallet needs that wallet's signature. | `routes/withdrawals.ts` |
| 11 | SIWE replay or phishing | Nonces are single use and consumed only after a valid signature. Domain, URI and chain are pinned, and expiry and not-before are checked. | `packages/auth/src/siwe.ts` |
| 12 | CSRF on cookie sessions | Cookies use `SameSite=Lax`. Any non-GET request carrying the session cookie must come from an allowed Origin. API keys never use cookies. | `apps/api/src/server.ts` |
| 13 | Free-trial farming | A proof-of-work puzzle has to be solved for each trial cookie. There is a per-cookie limit, a per-IP limit (on the daily-salted HMAC), and a **global daily USD budget**. Only free models are allowed. | `apps/api/src/abuse.ts` |
| 14 | SSRF through webhooks and URLs | Only https URLs are accepted, with no credentials. Every resolved IP must be public. The check runs again at delivery time (against DNS rebinding), and redirects are not followed. | `ssrf.ts`, worker |
| 15 | Webhook spoofing | HMAC-SHA256 signature over `t.body`, with a 5-minute tolerance. | `webhook.ts` |
| 16 | Request fingerprinting by hosts | The upstream body is built from an allow-list. `user`, `metadata` and similar fields are dropped, and host fields are removed from replies. `/v1/outgoing` shows exactly what is sent. | `packages/providers/src/upstream.ts` |
| 17 | Operator reads prompts (Sealed tier) | Requests are encrypted end to end to an attested enclave. The client verifies the attestation against **its own** trust list. Usage is signed by the enclave over the reply ciphertext. | `routes/sealed.ts`, `sdk` |
| 18 | Operator inflates a bill | Every charge is a leaf in a Merkle tree whose root is anchored on-chain. The SDK verifies a receipt against that root. | epochs, `ReceiptAnchor` |
| 19 | Reward snapshot gaming | Rewards are split by TWAB over the whole epoch, with a per-address cap and a minimum stake. A test checks that a whale who stakes in the last second earns less than a steady staker. | `twab.ts`, `epochs.ts` |
| 20 | x402 payment replay or a fake payment | The EIP-712 signature is verified off-chain. Each nonce is recorded once. Settlement happens on-chain, and the credit is reversed if it reverts. | `x402.ts`, signer |
| 21 | Admin abuse | Admins are allow-listed wallets with roles. Every write lands in `audit_log` with before and after values. Admin actions are refused when made with an API key. | `routes/admin.ts` |
| 22 | Secrets in logs | Logging redacts by key name (authorization, signature, api_key, mnemonic, …). | `packages/shared/src/log.ts` |

## Known gaps

These are honest gaps, not hidden ones.

- **x402 credit risk.** x402 credits are granted before on-chain settlement. A payer who front-runs with the
  same authorization nonce can make settlement revert after being served. The exposure per payment is the
  payment itself, and the credit is reversed (and the account frozen if it was spent). Production should
  settle before serving above a size threshold.
- **Mock TEE.** The bundled TEE is a mock. Real attestation formats (TDX quotes, NVIDIA CC reports) need their own
  verifiers and a measurement registry. `ProviderRegistry.sol` is the on-chain half of that.
- **Unverified pieces.** The `KmsKey` adapter, the S3/R2 blob storage, and running against a real Postgres (rather
  than PGlite) are written to interface but not verified by the test suite.
- **Edge rate limiting.** Rate limits live in Postgres, which is fine for moderate traffic. At high RPS, put a
  CDN or WAF limiter in front.
