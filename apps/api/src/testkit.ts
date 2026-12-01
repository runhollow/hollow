// Test helpers shared by the API tests (and the end-to-end tests in /tests).
import type { FastifyInstance } from "fastify";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { memoryDb } from "@hollow/db";
import { creditDeposit } from "@hollow/ledger";
import { testConfig, usdToMicro } from "@hollow/shared";
import { createCtx, type Ctx } from "./context";
import { buildServer } from "./server";
import { MemoryStorage } from "./storage";

export async function testApp(env: Record<string, string> = {}, over: Partial<Ctx> = {}) {
  const cfg = testConfig({ RATE_LIMIT_ANON_RPM: "1000", RATE_LIMIT_RPM_DEFAULT: "1000", ...env });
  const ctx = await createCtx({ cfg, db: await memoryDb(), storage: new MemoryStorage(), ...over });
  const app = await buildServer(ctx);
  return { ctx, app };
}

export async function signIn(app: FastifyInstance, wallet: PrivateKeyAccount = privateKeyToAccount(generatePrivateKey()), chainId = 31337) {
  const n = (await app.inject({ method: "GET", url: "/api/auth/nonce" })).json() as { nonce: string };
  const message = createSiweMessage({ address: wallet.address, chainId, domain: "localhost:8080", nonce: n.nonce, uri: "http://localhost:8080/login", version: "1", issuedAt: new Date() });
  const signature = await wallet.signMessage({ message });
  const r = await app.inject({ method: "POST", url: "/api/auth/verify", payload: { message, signature } });
  if (r.statusCode !== 200) throw new Error(`sign-in failed: ${r.body}`);
  const cookie = r.cookies.find((c) => c.name === "hollow_session")!.value;
  return { wallet, accountId: (r.json() as { account: { id: string } }).account.id, cookie: `hollow_session=${cookie}` };
}

export async function fund(ctx: Ctx, accountId: string, usd: string) {
  await ctx.db.tx((q) => creditDeposit(q, accountId, usdToMicro(usd), `test-fund:${accountId}:${Math.random()}`));
}

export async function newKey(app: FastifyInstance, cookie: string, body: Record<string, unknown> = {}) {
  const r = await app.inject({ method: "POST", url: "/api/keys", headers: { cookie }, payload: { name: "test", ...body } });
  if (r.statusCode !== 200) throw new Error(`key create failed: ${r.body}`);
  return (r.json() as { key: string; id: string });
}

/** Parse an SSE body into data payloads and comment lines. */
export function parseSse(body: string) {
  const data: string[] = [], comments: string[] = [], events: string[] = [];
  for (const block of body.split("\n\n")) {
    for (const line of block.split("\n")) {
      if (line.startsWith("data: ")) data.push(line.slice(6));
      else if (line.startsWith(": ")) comments.push(line.slice(2));
      else if (line.startsWith("event: ")) events.push(line.slice(7));
    }
  }
  return { data, comments, events };
}
