# Backend requests from the web app

Things the UI works around today. None of them blocks the app; each would remove hand-written code or a rough edge.

## 1. Response schemas in OpenAPI

`docs/openapi.json` describes request bodies only. Every response is untyped, so `src/lib/api/types.ts` is written by hand
from real responses recorded by `scripts/fixtures.ts`. Adding response schemas (zod → JSON Schema in `route()`) would let
`npm run gen:api` generate them and catch drift at compile time.

## 2. Admin lookups

- **Account search.** Freeze and promo take a raw account UUID. A `GET /api/admin/accounts?q=<address|id>` returning
  `{id, kind, wallets, frozen, balance}` would let an operator find the account from a wallet address.
- **Flags list.** There is `PUT /api/admin/flags/:key` but no `GET`, so the console can't show current values.
- **Disabled models.** `/v1/models` hides disabled models, so the console can only re-enable one by typing its ID.
  `GET /api/admin/models` with every model, enabled or not, would fix that.

## 3. Withdrawal deadline

The deadline is read from `voucher.message.deadline`. A top-level `expires_at` on each item of `GET /api/withdrawals`
(it already exists on the create response) would be clearer.

## 4. Media job history

Media jobs are listed from `localStorage`, because there is no `GET /v1/media/jobs`. That is defensible for privacy
(no prompt list server-side), but a list of `{id, model, status, created_at}` without prompts would let jobs started from
the API show up in the studio.

## 5. Nice to have

- `GET /api/me/usage` could return per-day totals as well, so the overview chart doesn't sum rows client-side.
- `Me.admin_role` values (`superadmin | operator | reviewer`) plus a list of the role's permissions, so the console can
  hide tabs a reviewer can't use instead of showing a 403.
