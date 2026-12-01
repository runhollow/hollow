// Run with its own env file (.env.signer): SIGNER_PRIVATE_KEY (or a KMS key), DEPOSIT_MNEMONIC, TREASURY_ADDRESS.
// The API never gets these. Put this process on a host with no inbound ports.
import { createDb, migrate } from "@hollow/db";
import { enqueue, runWorker } from "@hollow/queue";
import { createLogger, loadConfig } from "@hollow/shared";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { signerHandlers, viemWriter } from "./signer";

const cfg = loadConfig();
const log = createLogger({ name: "signer" });
const pk = process.env.SIGNER_PRIVATE_KEY as Hex | undefined;
if (!pk) throw new Error("SIGNER_PRIVATE_KEY is required (or wire KmsKey in apps/signer/src/signer.ts)");
const key = privateKeyToAccount(pk);
const db = await createDb(cfg);
await migrate(db);
const handlers = signerHandlers({ db, cfg, key, writer: viemWriter(cfg, key), log, mnemonic: process.env.DEPOSIT_MNEMONIC, treasury: process.env.TREASURY_ADDRESS as Hex | undefined });
log.info("signer up", { address: key.address });

const ac = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => ac.abort());
const tick = setInterval(() => { void enqueue(db, "withdrawal.expire", {}, { dedupeKey: `expire:${Math.floor(Date.now() / 300_000)}` }); }, 60_000);
await runWorker({ db, handlers, log, signal: ac.signal, concurrency: 2 });
clearInterval(tick);
await db.close();
