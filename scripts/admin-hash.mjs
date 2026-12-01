// Sets a new /admin (and /ui2) password. Run from the repo root: node scripts/admin-hash.mjs
// Type the new password at the prompt; only its scrypt hash is written, as ADMIN_PASSWORD_HASH in .env.dev,
// in the format apps/api/src/routes/site.ts checks. Restart the API afterwards so it reads the new hash.
import { randomBytes, scryptSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

const FILE = ".env.dev";
const rl = createInterface({ input: process.stdin, output: process.stdout });
const pw = (await rl.question("New admin password: ")).trim();
rl.close();
if (pw.length < 8) { console.error("Use at least 8 characters."); process.exit(1); }
const salt = randomBytes(16);
const line = `ADMIN_PASSWORD_HASH=scrypt$${salt.toString("hex")}$${scryptSync(pw, salt, 32).toString("hex")}`;
const env = readFileSync(FILE, "utf8");
const next = /^ADMIN_PASSWORD_HASH=.*$/m.test(env) ? env.replace(/^ADMIN_PASSWORD_HASH=.*$/m, () => line) : `${env.replace(/\n?$/, "\n")}${line}\n`;
writeFileSync(FILE, next);
console.log(`Saved the new password's hash to ${FILE}. Restart the API so it takes effect.`);
