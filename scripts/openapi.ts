// `npm run openapi`: writes docs/openapi.json from the route registry (the same zod schemas that validate requests).
import { mkdir, writeFile } from "node:fs/promises";
import { memoryDb } from "@hollow/db";
import { testConfig } from "@hollow/shared";
import { buildServer, createCtx } from "@hollow/app-api";

const ctx = await createCtx({ cfg: testConfig(), db: await memoryDb() });
const app = await buildServer(ctx);
const spec = (await app.inject({ method: "GET", url: "/openapi.json" })).json();
await mkdir("docs", { recursive: true });
await writeFile("docs/openapi.json", JSON.stringify(spec, null, 2) + "\n");
console.log(`docs/openapi.json: ${Object.keys(spec.paths).length} paths`);
await app.close();
await ctx.db.close();
