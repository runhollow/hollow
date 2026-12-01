import { loadConfig } from "@hollow/shared";
import { createCtx } from "./context";
import { buildServer } from "./server";

const cfg = loadConfig();
const ctx = await createCtx({ cfg });
const app = await buildServer(ctx);
await app.listen({ host: cfg.HOST, port: cfg.PORT });
ctx.log.info("api listening", { host: cfg.HOST, port: cfg.PORT, mockProviders: cfg.MOCK_PROVIDERS, db: cfg.DATABASE_URL ? "postgres" : `pglite:${cfg.PGLITE_DIR}` });

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.once(sig, async () => {
    ctx.log.info("shutting down", { sig });
    await app.close(); // stops accepting; in-flight streams finish and settle
    await ctx.db.close();
    process.exit(0);
  });
