import { loadConfig } from "@hollow/shared";
import { createDb, migrate } from "./index";

const cfg = loadConfig();
const db = await createDb(cfg);
await migrate(db);
console.log(`migrated (${db.driver})`);
await db.close();
