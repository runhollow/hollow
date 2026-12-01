// Ordered SQL migrations. Append only: never edit a migration that has shipped.
export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: "001_core",
    sql: `
create table accounts (
  id uuid primary key,
  kind text not null default 'user' check (kind in ('user','org')),
  name text,
  primary_address text,
  frozen boolean not null default false,
  hd_index bigint unique,
  created_at timestamptz not null default now()
);
create sequence hd_index_seq start 1;

create table account_wallets (
  address text primary key,               -- lowercased
  account_id uuid not null references accounts(id),
  kind text not null check (kind in ('eoa','1271','6492')),
  verified_at timestamptz not null default now()
);
create index account_wallets_acct on account_wallets(account_id);

create table org_members (
  org_id uuid not null references accounts(id),
  member_id uuid not null references accounts(id),
  role text not null check (role in ('owner','admin','developer','billing','viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, member_id)
);

create table siwe_nonces (nonce text primary key, expires_at timestamptz not null);

create table sessions (
  id uuid primary key,
  account_id uuid not null references accounts(id),
  token_hash text unique not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index sessions_exp on sessions(expires_at);

create table api_keys (
  id uuid primary key,
  account_id uuid not null references accounts(id),   -- the balance it spends (user or org)
  created_by uuid not null references accounts(id),
  name text not null,
  prefix text not null,
  key_hash text unique not null,
  scopes jsonb not null default '["inference"]',
  model_allowlist jsonb not null default '[]',
  cap_micro bigint,
  spent_micro bigint not null default 0,
  reserved_micro bigint not null default 0 check (reserved_micro >= 0),
  rate_limit_rpm int,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);
create index api_keys_acct on api_keys(account_id);

create table admins (
  address text primary key,
  role text not null check (role in ('superadmin','operator','reviewer')),
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigserial primary key,
  actor text not null,
  action text not null,
  target text,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);

create table feature_flags (key text primary key, value jsonb not null, updated_at timestamptz not null default now());

-- ---------------- ledger (double entry) ----------------
create table ledger_accounts (
  id bigserial primary key,
  owner text not null,             -- account uuid, or 'platform'
  code text not null,              -- available | held | revenue | external | promo | rewards_pool | overage | withdrawals_pending | reorg_loss | trial_cost
  balance_micro bigint not null default 0,
  allow_negative boolean not null default false,
  unique (owner, code),
  check (allow_negative or balance_micro >= 0)
);
create table ledger_txns (
  id bigserial primary key,
  kind text not null,
  idempotency_key text unique not null,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create table ledger_entries (
  id bigserial primary key,
  txn_id bigint not null references ledger_txns(id),
  ledger_account_id bigint not null references ledger_accounts(id),
  amount_micro bigint not null
);
create index ledger_entries_acct on ledger_entries(ledger_account_id, id);

-- ---------------- catalog ----------------
create table models (
  id text primary key,
  name text not null,
  maker text not null,
  kind text not null check (kind in ('chat','embedding','image','video','audio')),
  routes jsonb not null,           -- ordered upstream refs, e.g. ["openai:meta/llama-4", "mock:echo"]
  context int,
  vision boolean not null default false,
  tools boolean not null default false,
  tier text not null default 'anonymized' check (tier in ('anonymized','sealed')),
  free boolean not null default false,
  enabled boolean not null default true,
  unit text,
  created_at timestamptz not null default now()
);
create table model_prices (
  model_id text not null references models(id),
  version int not null,
  in_per_1m_micro bigint not null default 0,
  out_per_1m_micro bigint not null default 0,
  unit_micro bigint not null default 0,
  list_in_per_1m_micro bigint,
  list_out_per_1m_micro bigint,
  list_unit_micro bigint,
  list_source text,
  valid_from timestamptz not null default now(),
  primary key (model_id, version)
);

-- ---------------- calls & receipts ----------------
create table calls (
  id uuid primary key,
  account_id uuid references accounts(id),
  key_id uuid references api_keys(id),
  model_id text not null,
  price_version int not null,
  kind text not null,
  source text not null check (source in ('api','app','trial','x402')),
  provider text,
  tok_in bigint not null default 0,
  tok_out bigint not null default 0,
  units bigint not null default 0,
  held_micro bigint not null default 0,
  cost_micro bigint not null default 0,
  list_cost_micro bigint,
  discount_bps int not null default 0,
  status text not null check (status in ('held','settled','failed','released')),
  epoch bigint,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index calls_acct on calls(account_id, created_at);
create index calls_status on calls(status, created_at);
create index calls_epoch on calls(epoch) where status = 'settled';

create table receipts (
  call_id uuid primary key,
  epoch bigint not null,
  leaf text not null,
  fields jsonb not null,           -- the exact leaf values; no prompt, no reply, no IP
  created_at timestamptz not null default now()
);
create index receipts_epoch on receipts(epoch);

create table epochs (
  id bigint primary key,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  receipts_root text,
  receipts_count int,
  receipts_tree jsonb,
  rewards_root text,
  rewards_total_micro bigint,
  rewards_tree jsonb,
  anchor_tx text,
  rewards_tx text,
  status text not null default 'open' check (status in ('open','built','anchored'))
);

-- ---------------- chain ----------------
create table deposits (
  id bigserial primary key,
  chain_id int not null,
  tx_hash text not null,
  log_index int not null,
  block_number bigint not null,
  block_hash text not null,
  token text not null,
  symbol text not null,
  amount_raw numeric(78,0) not null,
  usd_micro bigint not null default 0,
  path text not null check (path in ('vault','hd','x402')),
  account_id uuid references accounts(id),
  status text not null check (status in ('credited','review','orphaned','rejected')),
  created_at timestamptz not null default now(),
  unique (chain_id, tx_hash, log_index)
);
create index deposits_acct on deposits(account_id, created_at);

create table unknown_inflows (
  id bigserial primary key,
  chain_id int not null,
  tx_hash text not null,
  log_index int not null,
  block_number bigint not null,
  token text not null,
  to_address text not null,
  account_id uuid,
  amount_raw numeric(78,0) not null,
  resolved boolean not null default false,
  unique (chain_id, tx_hash, log_index)
);

create table withdrawals (
  id uuid primary key,
  account_id uuid not null references accounts(id),
  to_address text not null,
  chain_id int not null,
  token text not null,
  amount_micro bigint not null,
  amount_raw numeric(78,0) not null,
  nonce numeric(78,0) unique not null,
  deadline bigint not null,
  signature text,
  status text not null check (status in ('signing','ready','executed','expired')),
  tx_hash text,
  created_at timestamptz not null default now()
);

create table stake_events (
  chain_id int not null,
  tx_hash text not null,
  log_index int not null,
  block_number bigint not null,
  block_time bigint not null,
  address text not null,
  delta numeric(78,0) not null,    -- signed change of the staked (tier-counting) amount
  primary key (chain_id, tx_hash, log_index)
);
create index stake_events_addr on stake_events(address, block_time);

create table indexer_cursors (
  chain_id int not null,
  stream text not null,
  block_number bigint not null,
  block_hash text not null,
  primary key (chain_id, stream)
);
create table indexer_checkpoints (
  chain_id int not null,
  block_number bigint not null,
  block_hash text not null,
  primary key (chain_id, block_number)
);

-- ---------------- jobs, queue, webhooks ----------------
create table media_jobs (
  id text primary key,
  account_id uuid,
  call_id uuid,
  model_id text not null,
  kind text not null,
  params jsonb not null,
  status text not null check (status in ('queued','running','succeeded','failed','delivered','expired')),
  progress int not null default 0,
  storage_key text,
  mime text,
  error text,
  webhook_url text,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);

create table queue_jobs (
  id bigserial primary key,
  queue text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','running','done','dead')),
  attempts int not null default 0,
  max_attempts int not null default 5,
  run_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  dedupe_key text unique,
  created_at timestamptz not null default now()
);
create index queue_ready on queue_jobs(queue, status, run_at);

create table webhooks (
  id uuid primary key,
  account_id uuid not null references accounts(id),
  url text not null,
  secret text not null,
  events jsonb not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------- abuse ----------------
create table rate_buckets (key text primary key, tokens double precision not null, updated_at timestamptz not null);
create table trial_usage (identity text not null, day text not null, chat int not null default 0, media int not null default 0, primary key (identity, day));
create table trial_budget (day text primary key, spent_micro bigint not null default 0);
create table pow_challenges (id text primary key, salt text not null, bits int not null, expires_at timestamptz not null);
create table x402_nonces (chain_id int not null, asset text not null, payer text not null, nonce text not null, created_at timestamptz not null default now(), primary key (chain_id, asset, payer, nonce));
`,
  },
  {
    id: "002_promo_codes",
    sql: `
-- Promo codes. Only a sha256 of the normalised code is stored, so a database leak gives away no live codes.
create table promo_codes (
  hash text primary key,
  hint text not null,
  amount_micro bigint not null check (amount_micro > 0),
  max_uses int not null default 1 check (max_uses > 0),
  uses int not null default 0,
  expires_at timestamptz,
  note text,
  created_by text not null,
  disabled_at timestamptz,
  created_at timestamptz not null default now()
);
create table promo_redemptions (
  code_hash text not null references promo_codes(hash),
  account_id uuid not null references accounts(id),
  amount_micro bigint not null,
  created_at timestamptz not null default now(),
  primary key (code_hash, account_id)
);
`,
  },
  {
    id: "003_site_settings",
    sql: `
-- Settings the operator edits from /admin (the CA shown in the landing hero). Plain key/value.
create table site_settings (key text primary key, value text not null, updated_at timestamptz not null default now());
`,
  },
];
