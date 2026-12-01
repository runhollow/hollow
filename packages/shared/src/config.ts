import { z } from "zod";

const bool = z.union([z.boolean(), z.string()]).transform((v) => v === true || v === "true" || v === "1");
const int = (d: number) => z.coerce.number().int().default(d);
const list = z.string().default("").transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean));
const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

export const ChainSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  rpcs: z.array(z.string()).default([]),
  confirmations: z.number().int().default(12),
  chunk: z.number().int().default(2000),
  startBlock: z.number().int().optional(),
  contracts: z
    .object({ vault: addr.optional(), gateway: addr.optional(), staking: addr.optional(), rewards: addr.optional(), anchor: addr.optional(), registry: addr.optional() })
    .default({}),
  stables: z.array(z.object({ symbol: z.string(), address: addr, decimals: z.number().int() })).default([]),
  token: z
    .object({
      symbol: z.string(),
      address: addr,
      decimals: z.number().int().default(18),
      // "fixed:0.012" (USD per token) | "univ3:<pool>:<seconds>:<0|1 token index>" | "none" (deposits wait for review)
      priceSource: z.string().default("none"),
    })
    .optional(),
});
export type ChainConfig = z.infer<typeof ChainSchema>;

export const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PROJECT_NAME: z.string().default("Hollow"),
  HOST: z.string().default("127.0.0.1"),
  PORT: int(8080),
  PUBLIC_ORIGINS: z.string().default("http://localhost:3000,http://localhost:8080").transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean)),
  SIWE_DOMAINS: list,
  BUILD_SHA: z.string().default(""),

  DATABASE_URL: z.string().default(""), // empty = embedded Postgres (PGlite)
  PGLITE_DIR: z.string().default("memory"), // "memory" or a folder path
  STORAGE_DIR: z.string().default("./data/blobs"),

  SESSION_SECRET: z.string().min(16).default("dev-only-session-secret-change-me"),
  KEY_PEPPER: z.string().min(16).default("dev-only-key-pepper-change-me"),
  API_KEY_PREFIX: z.string().default("vl_"),
  SESSION_TTL_HOURS: int(24),
  ADMIN_ADDRESSES: list,
  METRICS_TOKEN: z.string().default(""),
  /** /admin password as scrypt$<salt hex>$<hash hex> (never the password itself). Empty: /admin sign-in is off. */
  ADMIN_PASSWORD_HASH: z.string().default(""),

  ALLOWED_CHAIN_IDS: list.transform((a) => a.map(Number)),
  CHAINS_JSON: z.string().default("[]"),
  DEPOSIT_XPUB: z.string().default(""), // public only: the API derives addresses, it can never move funds
  TOKEN_REVIEW_USD: z.coerce.number().default(500),

  MOCK_PROVIDERS: bool.default(true),
  OPENAI_COMPAT_BASE_URL: z.string().default(""),
  OPENAI_COMPAT_API_KEY: z.string().default(""),
  ANTHROPIC_API_KEY: z.string().default(""),
  KIE_API_KEY: z.string().default(""),
  /** Magic Hour text-to-video (route prefix "magichour:"), 480p so the free plan works. */
  MAGIC_HOUR_API_KEY: z.string().default(""),
  /** ChatGPT models (route prefix "chatgpt:"). */
  OPENAI_API_KEY: z.string().default(""),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),
  /** Gemini models through Google's OpenAI-compatible endpoint (route prefix "gemini:"). */
  GEMINI_API_KEY: z.string().default(""),
  GEMINI_BASE_URL: z.string().default("https://generativelanguage.googleapis.com/v1beta/openai"),
  /** NVIDIA API catalog key for image models; falls back to OPENAI_COMPAT_API_KEY when that host is NVIDIA. */
  NVIDIA_API_KEY: z.string().default(""),

  HOLD_MARGIN_BPS: int(2000),
  MAX_OUTPUT_TOKENS: int(8192),
  MAX_REQUEST_SECONDS: int(600),
  UPSTREAM_TIMEOUT_MS: int(120_000),
  UPSTREAM_FIRST_BYTE_MS: int(30_000),

  TRIAL_ENABLED: bool.default(true),
  TRIAL_CHAT_PER_IDENTITY: int(30),
  TRIAL_MEDIA_PER_IDENTITY: int(5),
  TRIAL_DAILY_BUDGET_USD: z.coerce.number().default(5),
  TRIAL_POW_BITS: int(16),
  /** Comma-separated model ids the free trial may call. Empty: use each model's `free` flag from the catalog. */
  TRIAL_FREE_MODELS: list,
  MODELS_PAUSED: list, // hidden from /v1/models and refused, without touching the catalog rows (an upstream that hangs)

  RATE_LIMIT_RPM_DEFAULT: int(120),
  RATE_LIMIT_ANON_RPM: int(20),
  RETENTION_DAYS: int(30),

  EPOCH_SECONDS: int(86_400),
  REWARDS_POOL_USD_PER_EPOCH: z.coerce.number().default(0),
  REWARDS_MIN_STAKE_TOKENS: z.coerce.number().default(10_000),
  REWARDS_MAX_SHARE_BPS: int(1000),

  X402_ENABLED: bool.default(false),
  X402_CHAIN_ID: int(8453),
  X402_ASSET: z.string().default(""),
  X402_ASSET_NAME: z.string().default("USD Coin"),
  X402_ASSET_VERSION: z.string().default("2"),
  X402_ASSET_DECIMALS: int(6),
  X402_PAY_TO: z.string().default(""),
  X402_MIN_USD: z.coerce.number().default(0.05),

  WEBHOOK_TIMEOUT_MS: int(10_000),
});
export type Config = z.infer<typeof ConfigSchema> & { chains: ChainConfig[] };

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const c = ConfigSchema.parse(Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== "")));
  const chains = z.array(ChainSchema).parse(JSON.parse(c.CHAINS_JSON));
  if (c.NODE_ENV === "production") {
    if (c.SESSION_SECRET.startsWith("dev-only") || c.KEY_PEPPER.startsWith("dev-only")) throw new Error("Set SESSION_SECRET and KEY_PEPPER in production");
    if (c.MOCK_PROVIDERS) throw new Error("MOCK_PROVIDERS must be false in production");
  }
  const allowed = c.ALLOWED_CHAIN_IDS.length ? c.ALLOWED_CHAIN_IDS : chains.length ? chains.map((x) => x.id) : [31337];
  const domains = c.SIWE_DOMAINS.length ? c.SIWE_DOMAINS : c.PUBLIC_ORIGINS.map((o) => new URL(o).host);
  return { ...c, ALLOWED_CHAIN_IDS: allowed, SIWE_DOMAINS: domains, chains };
}

/** Config for tests: in-memory DB, mock providers, small limits. */
export const testConfig = (over: Record<string, string> = {}) =>
  loadConfig({ NODE_ENV: "test", TRIAL_POW_BITS: "4", ...over });
