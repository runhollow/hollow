import type { PublicClient, Hex } from "viem";
import type { Db } from "@hollow/db";
import { migrate, createDb } from "@hollow/db";
import { Catalog, seedCatalog } from "@hollow/pricing";
import { routerFromConfig, type ProviderRouter } from "@hollow/providers";
import { publicClientFor, stakingTiersAbi } from "@hollow/chain";
import { createLogger, loadConfig, type Config, type Logger } from "@hollow/shared";
import type { BillingCtx } from "@hollow/ledger";
import { LocalStorage, type BlobStorage } from "./storage";

export type Ctx = {
  cfg: Config;
  db: Db;
  catalog: Catalog;
  router: ProviderRouter;
  log: Logger;
  storage: BlobStorage;
  billing: BillingCtx;
  clientFor: (chainId: number) => PublicClient | null;
  /** Usage discount from staking tiers, in bps (0 when staking isn't configured). */
  discountFor: (accountId: string) => Promise<number>;
};

export async function createCtx(over: Partial<Ctx> & { cfg?: Config; db?: Db } = {}): Promise<Ctx> {
  const cfg = over.cfg ?? loadConfig();
  const db = over.db ?? (await createDb(cfg));
  await migrate(db);
  await seedCatalog(db);
  for (const a of cfg.ADMIN_ADDRESSES)
    await db.query("insert into admins (address, role) values ($1, 'superadmin') on conflict do nothing", [a.toLowerCase()]);
  const clients = new Map(cfg.chains.map((c) => [c.id, publicClientFor(c)]));
  const clientFor = (id: number) => clients.get(id) ?? null;

  const discountCache = new Map<string, { at: number; bps: number }>();
  const discountFor = async (accountId: string) => {
    const hit = discountCache.get(accountId);
    if (hit && Date.now() - hit.at < 300_000) return hit.bps;
    let bps = 0;
    const wallets = await db.query<{ address: Hex }>("select address from account_wallets where account_id = $1", [accountId]);
    for (const c of cfg.chains) {
      const client = clientFor(c.id);
      if (!client || !c.contracts.staking) continue;
      for (const w of wallets) {
        const v = await client.readContract({ address: c.contracts.staking as Hex, abi: stakingTiersAbi, functionName: "discountBpsOf", args: [w.address] }).catch(() => 0);
        bps = Math.max(bps, Number(v));
      }
    }
    discountCache.set(accountId, { at: Date.now(), bps });
    return bps;
  };

  return {
    cfg, db,
    catalog: new Catalog(db, 10_000, cfg.TRIAL_FREE_MODELS, cfg.MODELS_PAUSED),
    router: routerFromConfig(cfg),
    log: createLogger({ name: "api", level: cfg.NODE_ENV === "test" ? "error" : "info" }),
    storage: new LocalStorage(cfg.STORAGE_DIR),
    billing: { epochSeconds: cfg.EPOCH_SECONDS, accountHashSecret: cfg.SESSION_SECRET },
    clientFor,
    discountFor,
    ...over,
  };
}
