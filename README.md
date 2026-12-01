<p align="center">
  <img src="brand/banners/hollow-github-readme@2x.png" alt="Hollow: your question goes through, your name doesn't." width="100%">
</p>

<p align="center">
  <a href="https://getstatic.xyz"><b>getstatic.xyz</b></a> ·
  <a href="https://x.com/getstatic_ai">@getstatic_ai on X</a> ·
  <a href="https://github.com/static-ai-rh/getstatic">GitHub</a> ·
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/THREAT_MODEL.md">Threat model</a>
</p>

# Hollow

**A private gateway to AI models.** You ask Claude, Gemini, Nemotron and more through one API or the browser.
Hollow passes the prompt on and drops the rest: your IP, your key, your wallet, the `user` field and your headers.
The model host sees one shared key for everyone.

Hollow is in **public beta**. Every model runs on a daily free trial with no account and no wallet.

## What works today

| | Status | Notes |
|---|---|---|
| Anonymized chat | ● live | 17 chat models from Anthropic, NVIDIA, Google, Poolside and MiniMax |
| Image, video and music | ● live | One job queue. The result is downloaded once, then deleted |
| Free trial | ● live | 30 chats and 5 images or clips a day, after a short browser puzzle |
| `/v1` API (OpenAI and Anthropic formats) | ◐ built | API keys spend a balance, so they open when deposits do |
| Outgoing preview | ● live | `POST /v1/outgoing` shows the exact request a host would get |
| Sealed tier (prompt encrypted to an enclave) | ○ built | Works against a development enclave; needs a hardware enclave host |
| Stablecoin deposits, receipts anchored on-chain | ○ next | Contracts go to Base next. Receipts and Merkle trees already build each epoch |

The landing page reads the same status live from the API, so it never claims more than this deployment does.

## How it works

```
 you ──► Hollow gateway ──────────────────────────────► model host
         │ 01 Ask    pick a model, in the browser or through /v1
         │ 02 Strip  drop IP, key, wallet, user field, headers; send on one pooled key
         │ 03 Seal   optional: encrypt in the browser to an attested enclave
         │ 04 Prove  every charge is a leaf in an epoch's Merkle tree; the root is anchored on-chain
```

What Hollow **can't** do, stated plainly:

- Hide what you type. If the prompt names you, the host reads it.
- Stop a host from logging prompt text on the anonymized tier.
- Remove trust in us on that tier: the gateway reads the prompt in memory to pass it on. Requests aren't logged,
  prompts and replies aren't kept, and an IP is only held as a keyed hash that rotates daily.
- Make an answer correct. A receipt proves the charge, not the reply.

## Quick start

Node 22 or newer. No Docker and no external services: development uses PGlite (Postgres in WASM), mock model
hosts and a local chain.

```bash
npm install
npm test            # backend test suite
npm run typecheck
npm run dev         # API + worker on http://127.0.0.1:8080, data in ./data/pg
cd apps/web && npx next dev    # the web app on http://localhost:3000
```

Try the gateway:

```bash
curl -s localhost:8080/v1/models | head
curl -s -X POST localhost:8080/v1/outgoing -H 'content-type: application/json' \
  -d '{"model":"hollow-echo","messages":[{"role":"user","content":"hi"}],"user":"me@example.com"}'
```

Configuration lives in `.env` (copy `.env.example`). Real model hosts need their own keys
(`ANTHROPIC_API_KEY`, `OPENAI_COMPAT_API_KEY`, `GEMINI_API_KEY`, `KIE_API_KEY`, …). Never commit them.

### With a local chain

```bash
cd contracts && npm install && npm run node            # terminal 1: hardhat node
cd contracts && npm run deploy:localhost               # terminal 2: writes deployments/31337.json
# put the addresses into CHAINS_JSON (see .env.example), then:
npm run dev                                            # the indexer and an in-process signer start too
```

`contracts/scripts/deploy-mainnet.ts` deploys to Base. Rehearse it on a fork first (`npm run deploy:base:rehearse`).

## Layout

```
apps/web        Next.js site and app: landing, chat, playground, media, keys, proof, docs, admin
apps/api        Fastify API: auth, keys, gateway, billing, media, withdrawals, rewards, orgs, admin, sealed
apps/worker     media jobs, webhooks, epoch building, maintenance
apps/indexer    chain indexer with reorg handling
apps/signer     the only process with keys (vouchers, roots, x402 settlement, sweeps)
packages/*      shared, db, ledger, auth, pricing, providers, chain, queue, sdk
contracts/      Solidity (Hardhat 3): vault, withdrawal gateway, staking, rewards, receipt anchor, registry
docs/           ARCHITECTURE, THREAT_MODEL, RUNBOOK, openapi.json
brand/          logo, banners, X posts (images, and Remotion videos in brand/x-posts/remotion)
```

## API at a glance

| Area | Endpoints |
|---|---|
| Inference | `POST /v1/chat/completions` (OpenAI), `POST /v1/messages` (Anthropic), `POST /v1/embeddings`, `GET /v1/models` |
| Transparency | `POST /v1/outgoing`: the exact request a host would get |
| Media | `POST /v1/media/generations`, `GET /v1/media/jobs/:id` (`/events` SSE, `/content` single-use download) |
| Trial | `GET /api/trial/challenge`, `POST /api/trial/start`, `GET /api/trial/status` |
| Auth and keys | `GET /api/auth/nonce`, `POST /api/auth/verify` (SIWE), `GET/POST /api/keys` |
| Money and proof | `/api/withdrawals`, `/api/rewards`, `GET /api/epochs`, `GET /api/receipts/:callId` |
| Sealed | `GET /v1/sealed/attestation`, `POST /v1/sealed/chat/completions` |
| Ops | `/healthz`, `/readyz`, `/status`, `/metrics`, `/openapi.json` |

Pay per call without an account: send `X-PAYMENT` (x402, EIP-3009) to any `/v1/*` call. It is built and off by
default.

## Tested, and not yet tested

- **Covered by tests:**
  - ledger invariants, key spend caps, streaming billing (mid-stream breaks and disconnects), fallback and circuit breaking;
  - SIWE, trial proof-of-work and budgets;
  - deposits, reorg rollback, withdrawals end to end;
  - media jobs, signed webhooks, SSRF refusal;
  - receipt proofs, rewards, x402 with real EIP-3009 signatures, orgs and roles, admin and audit;
  - sealed chat through the SDK;
  - contracts (their own suite in `contracts/`).
- **Not exercised yet:** the KMS signer, S3/R2 storage, real TEE attestation formats, and the k6 load test.
