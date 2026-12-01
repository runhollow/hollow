import { createDb, migrate } from "@hollow/db";
import { routerFromConfig } from "@hollow/providers";
import { runWorker } from "@hollow/queue";
import { createLogger, loadConfig } from "@hollow/shared";
import { LocalStorage } from "@hollow/app-api";
import { workerHandlers, scheduleRecurring } from "./worker";
import { buildEpochs } from "./epochs";

const cfg = loadConfig();
const log = createLogger({ name: "worker" });
const db = await createDb(cfg);
await migrate(db);
const handlers = {
  ...workerHandlers({ db, cfg, router: routerFromConfig(cfg), storage: new LocalStorage(cfg.STORAGE_DIR), log, billing: { epochSeconds: cfg.EPOCH_SECONDS, accountHashSecret: cfg.SESSION_SECRET } }),
  "epoch.build": async () => { await buildEpochs(db, cfg, log); },
};
const ac = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => ac.abort());
await scheduleRecurring(db, cfg);
const tick = setInterval(() => void scheduleRecurring(db, cfg).catch(() => {}), 60_000);
log.info("worker up", { queues: Object.keys(handlers) });
await runWorker({ db, handlers, log, signal: ac.signal, concurrency: 4 });
clearInterval(tick);
await db.close();
