# Runbook

## Deploy

1. **Postgres 15 or newer.** Set `DATABASE_URL`, then run `npm run migrate`. The migrations are append-only and also
   run at boot.
2. **Contracts.** In `contracts/`, deploy, then set each contract's signer to the signer key's address. Put the
   addresses in `CHAINS_JSON`.
3. **Secrets.**
   - API, worker and indexer: `SESSION_SECRET`, `KEY_PEPPER` and `METRICS_TOKEN`, each 32 random bytes.
   - API: `DEPOSIT_XPUB`. Derive it with `xpubFromMnemonic` on an offline machine. The mnemonic goes **only**
     into the signer's env.
   - Signer only: `.env.signer`.
4. **Processes.** Run them separately, with `NODE_ENV=production` and `MOCK_PROVIDERS=false`:
   - `npm run api`: two or more replicas behind a load balancer, with `TRUST_PROXY=1`.
   - `npm run worker`: one or more.
   - `npm run indexer`: one. Extra replicas are safe but add nothing.
   - `npm run signer`: exactly one, on a private host with no inbound ports.
5. **Health.**
   - `/healthz` is liveness and `/readyz` checks the database.
   - `/status` shows per-model host and circuit state, chain cursors, the last epoch and queue depth.
   - Prometheus scrapes `/metrics` with `Authorization: Bearer $METRICS_TOKEN`.

## Alerts worth having

| Signal | Meaning | First step |
|---|---|---|
| `hollow_provider_circuit_open == 1` for 5m | A host keeps failing | Check the host's status. Its fallback routes should be serving. Change routes with `PATCH /api/admin/models/:id` if needed. |
| `hollow_reorgs_total` increases | A reorg deeper than `confirmations` | Check the indexer logs and `deposits` with status orphaned. Consider raising `confirmations`. |
| `hollow_overage_micro_total` growing fast | Holds are too small for real usage | Raise `HOLD_MARGIN_BPS`, or check one model's usage reporting. |
| `queue_jobs` dead > 0 | A job failed every retry | Look at `GET /api/admin/queue/dead`, fix the cause, then `POST /api/admin/queue/:id/retry`. |
| `/api/admin/overview` shows `ledger.ok == false` | The ledger invariant broke | **Stop the API** (`npm run api` replicas to 0). Do not settle more calls. Investigate with `checkInvariants`. This should never happen. |
| `open_holds` keeps growing | Settlements are stuck | The worker's maintenance job releases holds older than 2 × `MAX_REQUEST_SECONDS`. Check that the worker is running. |

## Common operations

- **Change a price.** `POST /api/admin/models/:id/prices` creates a new price version. Calls already made keep
  the version they were billed at.
- **Deposit waiting for review.** `GET /api/admin/deposits` lists them. Then either
  `POST /api/admin/deposits/:id/approve {usd}` or `.../reject`.
- **Unmatched transfer.** `GET /api/admin/inflows`, then `POST /api/admin/inflows/:id/assign {account_id, usd}`.
- **Freeze an account.** `POST /api/admin/accounts/:id/freeze {frozen, reason}`. This needs the superadmin role.
- **Rotate the signer.** Generate a new key, then call `setSigner(newSigner)` on WithdrawalGateway,
  ReceiptAnchor and RewardsDistributor (owner only). Swap `SIGNER_PRIVATE_KEY` and restart the signer.
  Vouchers signed by the old key stop working once the gateway's signer changes; the user re-requests, and
  expired vouchers are refunded automatically.
- **Take a model out.** `PATCH /api/admin/models/:id {enabled:false}`. The catalog cache refreshes within 10 seconds.
- **Turn off the free trial.** Set `TRIAL_ENABLED=false` and restart the API. Or set `TRIAL_DAILY_BUDGET_USD=0`,
  which stops new trial calls once today's budget is spent.

## Backups and retention

- Back up Postgres continuously with point-in-time recovery. The ledger is the source of truth; nothing on disk
  is needed to rebuild balances.
- Media results are deleted on first download, or `RESULT_TTL_MINUTES` (60) after they finish.
- Receipts hold no content, so they are kept for audits.
- Calls are financial records. Purge or aggregate them after `RETENTION_DAYS` only if your jurisdiction allows it.
