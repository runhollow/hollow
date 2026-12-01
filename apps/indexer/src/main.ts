// One indexer loop per configured chain. Safe to run several replicas: every chunk is one DB transaction and
// all writes are idempotent (unique (chain, tx, log) keys and ledger idempotency keys).
import { createDb, migrate } from "@hollow/db";
import { publicClientFor, tokenPriceMicro, ViemReader } from "@hollow/chain";
import { createLogger, loadConfig } from "@hollow/shared";
import { runIndexer } from "./indexer";

const cfg = loadConfig();
const log = createLogger({ name: "indexer" });
const db = await createDb(cfg);
await migrate(db);
if (!cfg.chains.length) log.warn("CHAINS_JSON is empty: nothing to index");
const ac = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => ac.abort());

await Promise.all(
  cfg.chains.map((chain) => {
    const client = publicClientFor(chain);
    if (!client) { log.warn("chain has no RPC, skipped", { chain: chain.id }); return Promise.resolve(); }
    let cached: { at: number; p: bigint | null } | null = null;
    const tokenPrice = async () => {
      if (!chain.token) return null;
      if (cached && Date.now() - cached.at < 60_000) return cached.p;
      cached = { at: Date.now(), p: await tokenPriceMicro(chain.token.priceSource, client).catch(() => null) };
      return cached.p;
    };
    return runIndexer({ db, cfg, chain, reader: new ViemReader(chain.id, client), log: log.child({ chain: chain.id }), tokenPrice }, ac.signal);
  }),
);
await db.close();
