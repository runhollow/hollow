// Model catalog lives in the DB (editable from the admin API, prices versioned). This is the seed.
// Route refs: "<adapter>:<upstream id>[?opt=v&...]", tried in order (fallback before the first byte only).
import { big, type Q } from "@hollow/db";
import { usdToMicro } from "@hollow/shared";

export type Kind = "chat" | "embedding" | "image" | "video" | "audio";
export type Price = {
  version: number; inPer1m: bigint; outPer1m: bigint; unit: bigint;
  listInPer1m: bigint | null; listOutPer1m: bigint | null; listUnit: bigint | null; listSource: string | null;
};
export type Model = {
  id: string; name: string; maker: string; kind: Kind; routes: string[]; context: number | null; vision: boolean; tools: boolean;
  tier: "anonymized" | "sealed"; free: boolean; enabled: boolean; unit: string | null; price: Price;
};

type Seed = Omit<Model, "price" | "enabled" | "vision" | "tools" | "tier" | "free" | "context" | "unit"> & Partial<Pick<Model, "vision" | "tools" | "tier" | "free" | "context" | "unit">> & {
  price: [string, string] | [string];
  list?: { price: [string, string] | [string]; source: string };
};

const CLAUDE_LIST = "platform.claude.com pricing (cached 2026-11-03)";
export const SEED: Seed[] = [
  { id: "hollow-echo", name: "Hollow Echo (dev)", maker: "Hollow", kind: "chat", routes: ["mock:echo"], context: 32000, tools: true, free: true, price: ["0.05", "0.2"] },
  { id: "hollow-echo-pro", name: "Hollow Echo Pro (dev)", maker: "Hollow", kind: "chat", routes: ["mock:flaky", "mock:echo"], context: 32000, price: ["1", "3"] },
  { id: "claude-haiku-5.5", name: "Claude Haiku 5.5", maker: "Anthropic", kind: "chat", routes: ["anthropic:claude-haiku-5-5?effort=low"], context: 95000, vision: true, tools: true, price: ["0.12", "0.6"], list: { price: ["0.10", "0.50"], source: CLAUDE_LIST } },
  { id: "claude-sonnet-5.5", name: "Claude Sonnet 5.5", maker: "Anthropic", kind: "chat", routes: ["anthropic:claude-sonnet-5-5?effort=medium&fallbacks=default&think=2048"], context: 1_000_000, vision: true, tools: true, price: ["2.4", "12"], list: { price: ["2", "10"], source: CLAUDE_LIST } },
  { id: "claude-opus-5.5", name: "Claude Opus 5.5", maker: "Anthropic", kind: "chat", routes: ["anthropic:claude-opus-5-5?effort=medium&fallbacks=default&think=2048"], context: 1_000_000, vision: true, tools: true, price: ["4.8", "24"], list: { price: ["4", "20"], source: CLAUDE_LIST } },
  // NVIDIA API catalog (OPENAI_COMPAT_BASE_URL=https://integrate.api.nvidia.com/v1): one key, many makers' open-weight
  // models, picked by the upstream id. Prices are ours and editable from the admin API; no list price until each
  // one is checked on the maker's own page, so nothing claims "below list" for them yet.
  { id: "claude-fable-5.2", name: "Claude Fable 5.2", maker: "Anthropic", kind: "chat", routes: ["anthropic:claude-fable-5-2?effort=low&think=4096"], context: 1_000_000, vision: true, tools: true, price: ["9.6", "48"], list: { price: ["8", "40"], source: CLAUDE_LIST } },
  { id: "claude-opus-5", name: "Claude Opus 5", maker: "Anthropic", kind: "chat", routes: ["anthropic:claude-opus-5?effort=low&think=2048"], context: 1_000_000, vision: true, tools: true, price: ["6", "30"], list: { price: ["5", "25"], source: CLAUDE_LIST } },
  { id: "claude-sonnet-5", name: "Claude Sonnet 5", maker: "Anthropic", kind: "chat", routes: ["anthropic:claude-sonnet-5?effort=low&think=2048"], context: 1_000_000, vision: true, tools: true, price: ["2.4", "12"], list: { price: ["2", "10"], source: CLAUDE_LIST } },
  { id: "nemotron-3.5-lightning", name: "Nemotron 3.5 Lightning", maker: "NVIDIA", kind: "chat", routes: ["openai:nvidia/nemotron-3.5-lightning-30b-a3b?thinking=off"], context: 128000, tools: true, free: true, price: ["0.05", "0.2"] },
  { id: "minimax-m3.1-flash", name: "MiniMax M3.1 Flash", maker: "MiniMax", kind: "chat", routes: ["openai:minimaxai/minimax-m3.1-flash?thinking=off"], context: 200000, tools: true, free: true, price: ["0.15", "0.6"] },
  { id: "nemotron-3.5-bolt", name: "Nemotron 3.5 Bolt", maker: "NVIDIA", kind: "chat", routes: ["openai:nvidia/nemotron-3.5-bolt-e4b"], context: 128000, free: true, price: ["0.03", "0.12"] },
  { id: "nemotron-3-nano-omni", name: "Nemotron 3 Nano Omni", maker: "NVIDIA", kind: "chat", routes: ["openai:nvidia/nemotron-3-nano-omni-30b-a3b-reasoning?thinking=off"], context: 128000, vision: true, free: true, price: ["0.05", "0.2"] },
  { id: "laguna-xs-2.1", name: "Laguna XS 2.1", maker: "Poolside", kind: "chat", routes: ["openai:poolside/laguna-xs-2.1"], context: 128000, tools: true, free: true, price: ["0.1", "0.4"] },
  { id: "glm-5.3-flash", name: "GLM 5.3 Flash", maker: "Z.ai", kind: "chat", routes: ["openai:z-ai/glm-5.3-flash"], context: 128000, tools: true, price: ["0.1", "0.4"] },
  { id: "nemotron-3.5-super-vl", name: "Nemotron 3.5 Super VL", maker: "NVIDIA", kind: "chat", routes: ["openai:nvidia/nemotron-3.5-super-vl-120b-a12b?thinking=off"], context: 128000, vision: true, price: ["0.3", "1.2"] },
  { id: "step-5-preview", name: "Step 5 Preview", maker: "StepFun", kind: "chat", routes: ["openai:stepfun-ai/step-5-preview?effort=low&think=2048"], context: 64000, price: ["0.4", "1.6"] },
  { id: "nemotron-3-ultra", name: "Nemotron 3 Ultra", maker: "NVIDIA", kind: "chat", routes: ["openai:nvidia/nemotron-3-ultra-550b-a55b?thinking=off"], context: 128000, tools: true, price: ["0.6", "1.8"] },
  { id: "mistral-large-4", name: "Mistral Large 4", maker: "Mistral", kind: "chat", routes: ["openai:mistralai/mistral-large-4-1t-a52b?think=3072"], context: 128000, tools: true, price: ["1", "3"] },
  { id: "kimi-k3.1-pro", name: "Kimi K3.1 Pro", maker: "Moonshot", kind: "chat", routes: ["openai:moonshotai/kimi-k3.1-pro"], context: 256000, tools: true, price: ["1", "5"] },
  // ChatGPT (OPENAI_API_KEY) and Gemini (GEMINI_API_KEY): shown as unavailable until their key is set.
  { id: "gpt-5-mini", name: "GPT-5 mini", maker: "OpenAI", kind: "chat", routes: ["chatgpt:gpt-5-mini?effort=minimal&maxparam=completion&think=1024"], context: 400000, vision: true, tools: true, free: true, price: ["0.3", "2.4"] },
  { id: "gpt-5", name: "GPT-5", maker: "OpenAI", kind: "chat", routes: ["chatgpt:gpt-5?effort=low&maxparam=completion&think=2048"], context: 400000, vision: true, tools: true, price: ["1.5", "12"] },
  // Gemini ids checked against GET /v1beta/models on 2026-11-28; 2.5 is closed to new keys, Pro needs a paid tier.
  { id: "gemini-3.6-flash", name: "Gemini 3.6 Flash", maker: "Google", kind: "chat", routes: ["gemini:gemini-3.6-flash?effort=none"], context: 1_000_000, vision: true, tools: true, free: true, price: ["0.36", "3"] },
  { id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", maker: "Google", kind: "chat", routes: ["gemini:gemini-3.5-flash?effort=none"], context: 1_000_000, vision: true, tools: true, free: true, price: ["0.36", "3"] },
  { id: "gemini-3-flash", name: "Gemini 3 Flash", maker: "Google", kind: "chat", routes: ["gemini:gemini-3-flash-preview?effort=none"], context: 1_000_000, vision: true, tools: true, free: true, price: ["0.36", "3"] },
  { id: "gemini-3.5-flash-lite", name: "Gemini 3.5 Flash-Lite", maker: "Google", kind: "chat", routes: ["gemini:gemini-3.5-flash-lite"], context: 1_000_000, vision: true, tools: true, free: true, price: ["0.12", "0.48"] },
  { id: "hollow-embed", name: "Hollow Embed (dev)", maker: "Hollow", kind: "embedding", routes: ["mock:embed"], context: 8192, free: true, price: ["0.02", "0"] },
  { id: "hollow-image", name: "Hollow Image (dev)", maker: "Hollow", kind: "image", routes: ["mockmedia:image"], unit: "image", free: true, price: ["0.004"] },
  { id: "flux-2-klein", name: "FLUX.2 Klein 4B", maker: "Black Forest Labs", kind: "image", routes: ["nvidia:black-forest-labs/flux.2-klein-4b"], unit: "image", free: true, price: ["0.003"] },
  { id: "z-image", name: "Z-Image", maker: "Alibaba", kind: "image", routes: ["kie:z-image"], unit: "image", price: ["0.006"] },
  { id: "nano-banana-2-lite", name: "Nano Banana 2 Lite", maker: "Google", kind: "image", routes: ["kie:nano-banana-2-lite"], unit: "image", price: ["0.03"] },
  { id: "ltx-2.5", name: "LTX 2.5", maker: "Lightricks", kind: "video", routes: ["magichour:ltx-2.5"], unit: "second", free: true, price: ["0.04"] },
  { id: "seedance-2-fast", name: "Seedance 2.0 Fast", maker: "ByteDance", kind: "video", routes: ["kie:bytedance/seedance-2-fast"], unit: "second", price: ["0.16"] },
  { id: "suno-v6-mini", name: "Suno V6 Mini", maker: "Suno", kind: "audio", routes: ["kie:ai-music-api/generate"], unit: "song", price: ["0.09"] },
  { id: "hollow-sealed-echo", name: "Hollow Sealed Echo (dev TEE)", maker: "Hollow", kind: "chat", routes: ["sealed:mock-tee"], context: 32000, tier: "sealed", price: ["0.5", "1.5"] },
];

const m1 = (s?: string) => (s == null ? 0n : usdToMicro(s));

/** Models the upstream host has shut down. Kept as disabled rows so old usage and receipts still resolve. */
// Gemma 4 on Google's API: frequent 503s, and its reasoning arrives inside the answer text (checked 2026-11-28).
const RETIRED = ["llama-4-maverick", "gemini-2.5-flash", "gemini-2.5-pro", "gemma-4-31b", "gemma-4-26b-a4b",
  // the dev models' ids before the renames (Veil, then Static); their hollow-* rows replace them
  "veil-echo", "veil-echo-pro", "veil-embed", "veil-image", "veil-sealed-echo",
  "static-echo", "static-echo-pro", "static-embed", "static-image", "static-sealed-echo"];

/** Seed route changes for rows that already exist: applied only while a row still has the old seed routes,
 *  so a route an operator set from the admin API is never overwritten. */
const ROUTE_UPDATES: [id: string, from: string[], to: string[]][] = [
  ["nemotron-3.5-lightning", ["openai:nvidia/nemotron-3.5-lightning-30b-a3b"], ["openai:nvidia/nemotron-3.5-lightning-30b-a3b?thinking=off"]],
  ["minimax-m3.1-flash", ["openai:minimaxai/minimax-m3.1-flash"], ["openai:minimaxai/minimax-m3.1-flash?thinking=off"]],
  ["nemotron-3.5-super-vl", ["openai:nvidia/nemotron-3.5-super-vl-120b-a12b"], ["openai:nvidia/nemotron-3.5-super-vl-120b-a12b?thinking=off"]],
  ["step-5-preview", ["openai:stepfun-ai/step-5-preview"], ["openai:stepfun-ai/step-5-preview?effort=low&think=2048"]],
  ["nemotron-3-ultra", ["openai:nvidia/nemotron-3-ultra-550b-a55b"], ["openai:nvidia/nemotron-3-ultra-550b-a55b?thinking=off"]],
  ["claude-sonnet-5.5", ["anthropic:claude-sonnet-5-5?effort=medium&fallbacks=default"], ["anthropic:claude-sonnet-5-5?effort=medium&fallbacks=default&think=2048"]],
  ["claude-opus-5.5", ["anthropic:claude-opus-5-5?effort=medium&fallbacks=default"], ["anthropic:claude-opus-5-5?effort=medium&fallbacks=default&think=2048"]],
  ["mistral-large-4", ["openai:mistralai/mistral-large-4-1t-a52b"], ["openai:mistralai/mistral-large-4-1t-a52b?think=3072"]],
];

export async function seedCatalog(q: Q) {
  await q.query("update models set enabled = false where id = any($1) and enabled", [RETIRED]);
  for (const [id, from, to] of ROUTE_UPDATES)
    await q.query("update models set routes = $3 where id = $1 and routes::text = $2::jsonb::text", [id, JSON.stringify(from), JSON.stringify(to)]);
  for (const s of SEED) {
    const ins = await q.query(
      `insert into models (id, name, maker, kind, routes, context, vision, tools, tier, free, unit) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       on conflict (id) do nothing returning id`,
      [s.id, s.name, s.maker, s.kind, JSON.stringify(s.routes), s.context ?? null, !!s.vision, !!s.tools, s.tier ?? "anonymized", !!s.free, s.unit ?? null],
    );
    if (!ins.length) continue;
    const chat = s.kind === "chat" || s.kind === "embedding";
    await q.query(
      `insert into model_prices (model_id, version, in_per_1m_micro, out_per_1m_micro, unit_micro, list_in_per_1m_micro, list_out_per_1m_micro, list_unit_micro, list_source)
       values ($1, 1, $2, $3, $4, $5, $6, $7, $8)`,
      [s.id, chat ? m1(s.price[0]) : 0n, chat ? m1(s.price[1]) : 0n, chat ? 0n : m1(s.price[0]),
        s.list && chat ? m1(s.list.price[0]) : null, s.list && chat ? m1(s.list.price[1]) : null, s.list && !chat ? m1(s.list.price[0]) : null, s.list?.source ?? null],
    );
  }
}

type Row = Record<string, unknown>;
const toModel = (r: Row): Model => ({
  id: r.id as string, name: r.name as string, maker: r.maker as string, kind: r.kind as Kind, routes: r.routes as string[],
  context: (r.context as number | null) ?? null, vision: !!r.vision, tools: !!r.tools, tier: r.tier as Model["tier"], free: !!r.free,
  enabled: !!r.enabled, unit: (r.unit as string | null) ?? null,
  price: {
    version: Number(r.version), inPer1m: big(r.in_per_1m_micro), outPer1m: big(r.out_per_1m_micro), unit: big(r.unit_micro),
    listInPer1m: r.list_in_per_1m_micro == null ? null : big(r.list_in_per_1m_micro),
    listOutPer1m: r.list_out_per_1m_micro == null ? null : big(r.list_out_per_1m_micro),
    listUnit: r.list_unit_micro == null ? null : big(r.list_unit_micro), listSource: (r.list_source as string | null) ?? null,
  },
});

const SELECT = `select m.*, p.version, p.in_per_1m_micro, p.out_per_1m_micro, p.unit_micro, p.list_in_per_1m_micro, p.list_out_per_1m_micro, p.list_unit_micro, p.list_source
  from models m join lateral (select * from model_prices p where p.model_id = m.id and p.valid_from <= now() order by p.version desc limit 1) p on true`;

export class Catalog {
  private cache: { at: number; models: Model[] } | null = null;
  /** freeIds: when non-empty, it replaces the per-model `free` flag, so an operator picks the trial models in config. "*" frees every model. */
  /** pausedIds: models switched off by config (an upstream host that hangs); the rows and prices stay as they are. */
  constructor(private q: Q, private ttlMs = 10_000, private freeIds: string[] = [], private pausedIds: string[] = []) {}
  async all(): Promise<Model[]> {
    if (!this.cache || Date.now() - this.cache.at > this.ttlMs) {
      let models = (await this.q.query<Row>(`${SELECT} order by m.kind, m.id`)).map(toModel);
      if (this.freeIds.length) { const all = this.freeIds.includes("*"); models = models.map((m) => ({ ...m, free: all || this.freeIds.includes(m.id) })); }
      if (this.pausedIds.length) models = models.map((m) => (this.pausedIds.includes(m.id) ? { ...m, enabled: false } : m));
      this.cache = { at: Date.now(), models };
    }
    return this.cache.models;
  }
  async get(id: string) { return (await this.all()).find((m) => m.id === id && m.enabled); }
  invalidate() { this.cache = null; }
}

/** New price version (old calls keep the version they were billed at). */
export async function setPrice(q: Q, modelId: string, p: { inPer1m?: bigint; outPer1m?: bigint; unit?: bigint; listInPer1m?: bigint | null; listOutPer1m?: bigint | null; listUnit?: bigint | null; listSource?: string | null }) {
  const cur = await q.one<{ v: number }>("select max(version) v from model_prices where model_id = $1", [modelId]);
  const v = Number(cur?.v ?? 0) + 1;
  await q.query(
    `insert into model_prices (model_id, version, in_per_1m_micro, out_per_1m_micro, unit_micro, list_in_per_1m_micro, list_out_per_1m_micro, list_unit_micro, list_source)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [modelId, v, p.inPer1m ?? 0n, p.outPer1m ?? 0n, p.unit ?? 0n, p.listInPer1m ?? null, p.listOutPer1m ?? null, p.listUnit ?? null, p.listSource ?? null],
  );
  return v;
}
