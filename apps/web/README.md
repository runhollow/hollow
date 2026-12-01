# @hollow/web

The Hollow marketing site and dApp: Next 16 (App Router), Tailwind v4, wagmi 3 + viem, TanStack Query.

## Run

```bash
# from the repo root, with the API on :8080 (npm run dev)
cp apps/web/.env.example apps/web/.env.local
npm run dev -w @hollow/web        # http://localhost:3000
```

The web app proxies `/api`, `/v1`, `/openapi.json`, `/healthz` and `/readyz` to `API_URL` (default `http://127.0.0.1:8080`),
so cookies and CSRF stay same-origin. The API's `/status` JSON is at `/_api/status`, because `/status` is a page.

## Local chain (Hardhat)

To try deposits, withdrawals, staking and reward claims without a real network:

```bash
cd contracts && npx hardhat node                 # terminal 1, :8545
cd contracts && npm run deploy:localhost         # terminal 2; same addresses as the .env.example CHAINS_JSON
# Mine a block every 2s, so the indexer's confirmations arrive (hardhat otherwise mines only on a new tx):
curl -s -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"evm_setIntervalMining","params":[2000]}' http://127.0.0.1:8545
```

API (`.env` at the repo root): set `CHAINS_JSON` to the commented hardhat example, `SIGNER_PRIVATE_KEY` to Hardhat
account #0 (it's the deployer, so it is the signer on the gateway, anchor and distributor), and optionally
`DEPOSIT_XPUB`/`DEPOSIT_MNEMONIC` from the hardhat test mnemonic for personal deposit addresses. For a quick reward
claim, `EPOCH_SECONDS=300` and `REWARDS_POOL_USD_PER_EPOCH=1`; claims open after the distributor's 1h challenge window,
which you can skip locally with `evm_increaseTime`.

Web (`apps/web/.env.local`): `NEXT_PUBLIC_CHAINS` with the same JSON, and `NEXT_PUBLIC_DEV_WALLET=1` for a
"Dev wallet · Hardhat #0" connector that signs through the node's unlocked account. Use it in a browser without a
wallet extension. It only appears when every configured chain is 31337 or 1337.

## Environment

| Variable | What it does |
|---|---|
| `API_URL` | Where the proxy sends API traffic (server side). |
| `NEXT_PUBLIC_SITE_URL` | Public origin, used for absolute social-card URLs. |
| `NEXT_PUBLIC_CHAINS` | Chains and contracts for on-chain actions, the same JSON shape as the API's `CHAINS_JSON`. Without it, deposit, withdraw and staking show "not configured". |
| `NEXT_PUBLIC_DEV_WALLET` | `1` adds a local-only wallet backed by Hardhat account #0 (see Local chain). |
| `NEXT_PUBLIC_RPC_URLS` | Extra RPC origins allowed by the CSP `connect-src`. |
| `NEXT_PUBLIC_TEE_VENDORS`, `NEXT_PUBLIC_TEE_MEASUREMENTS` | The trust list sealed chat verifies attestations against. The example values trust the bundled mock TEE only. |

## Layout

- `src/app/(site)`: landing, models, status, proof explorer, free trial, docs.
- `src/app/app`: the dApp (overview, playground, media, sealed chat, deposit, withdraw, stake and rewards, ledger, activity, proof, keys, webhooks, organizations, settings, admin).
- `src/lib`: API client and types, query hooks, SIWE, wallet transactions (`tx.ts`), money in micro-USD `bigint`, PoW and SSE parsers.
- `src/components`: UI primitives (`ui/`), landing sections (`site/`), app shell (`app/`), receipt verifier, chat view.

The marketing site has its own layout system, scoped to `.site` in `globals.css`: a fluid unit (`--u`, 1px at a
1440 window), a 40-unit inset, four 340-unit columns of bordered cells (`Frame`, `Row`, `Cell` in
`site/frame.tsx`), and one page background that tweens between `ink`, `fog` and `accent` as sections with
`data-tone` enter. Sizes are written as `u(n)` or `calc(n * var(--u))`; phones switch to a fixed scale and one
column. The dApp under `/app` does not use it.

## Check

```bash
npx tsc -p apps/web/tsconfig.json --noEmit   # next.config skips type errors at build; check here
npx vitest run apps/web
node --import tsx apps/web/scripts/fixtures.ts   # refresh recorded API responses
```

See `BACKEND-REQUESTS.md` for what the UI works around today.
