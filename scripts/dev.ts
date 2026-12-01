// `npm run dev`: everything in one process on an embedded Postgres (PGlite) with mock model hosts.
// API + worker (+ epoch builder) always; the indexer for each chain with an RPC; the signer when a key is set.
// Production runs these as separate processes (see docs/RUNBOOK.md) on real Postgres.
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { publicClientFor, tokenPriceMicro, ViemReader } from "@hollow/chain";
import { runWorker } from "@hollow/queue";
import { createLogger, loadConfig } from "@hollow/shared";
import { buildServer, createCtx } from "@hollow/app-api";
import { buildEpochs, scheduleRecurring, workerHandlers } from "@hollow/app-worker";
import { runIndexer } from "@hollow/app-indexer";
import { signerHandlers, viemWriter } from "@hollow/app-signer";

const cfg = loadConfig({ PGLITE_DIR: "./data/pg", ...process.env });
const log = createLogger({ name: "dev" });
const ctx = await createCtx({ cfg });
const app = await buildServer(ctx);
await app.listen({ host: cfg.HOST, port: cfg.PORT });
log.info(`API on http://${cfg.HOST}:${cfg.PORT}  (OpenAPI: /openapi.json, status: /status)`);

const ac = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => ac.abort());

let handlers = {
  ...workerHandlers({ db: ctx.db, cfg, router: ctx.router, storage: ctx.storage, log: log.child({ svc: "worker" }), billing: ctx.billing }),
  "epoch.build": async () => { await buildEpochs(ctx.db, cfg, log); },
};
const pk = process.env.SIGNER_PRIVATE_KEY as Hex | undefined;
if (pk) {
  const key = privateKeyToAccount(pk);
  handlers = { ...handlers, ...signerHandlers({ db: ctx.db, cfg, key, writer: viemWriter(cfg, key), log: log.child({ svc: "signer" }), mnemonic: process.env.DEPOSIT_MNEMONIC, treasury: process.env.TREASURY_ADDRESS as Hex | undefined }) };
  log.info("signer enabled in-process (dev only)", { address: key.address });
}
await scheduleRecurring(ctx.db, cfg);
const tick = setInterval(() => void scheduleRecurring(ctx.db, cfg).catch(() => {}), 60_000);

const loops: Promise<unknown>[] = [runWorker({ db: ctx.db, handlers, log, signal: ac.signal })];
for (const chain of cfg.chains) {
  const client = publicClientFor(chain);
  if (!client) continue;
  const tokenPrice = async () => (chain.token ? tokenPriceMicro(chain.token.priceSource, client).catch(() => null) : null);
  loops.push(runIndexer({ db: ctx.db, cfg, chain, reader: new ViemReader(chain.id, client), log: log.child({ svc: "indexer", chain: chain.id }), tokenPrice }, ac.signal));
}
await Promise.all(loops);
clearInterval(tick);
await app.close();
await ctx.db.close();
