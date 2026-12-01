import { describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { getAddress, type PublicClient } from "viem";
import { memoryDb } from "@hollow/db";
import { upsertAccountByWallet } from "@hollow/ledger";
import { createKey, createSession, issueNonce, keyAllows, keyFromRaw, purgeSessions, requirePerm, revokeSession, sessionAccountId, verifySiwe } from "./index";
import { createOrg } from "@hollow/ledger";

const domain = "app.hollow.test";
async function signed(over: Partial<Parameters<typeof createSiweMessage>[0]> = {}, nonce?: string) {
  const acct = privateKeyToAccount(generatePrivateKey());
  const message = createSiweMessage({ domain, address: acct.address, uri: `https://${domain}`, version: "1", chainId: 8453, nonce: nonce ?? "x".repeat(16), ...over });
  return { acct, message, signature: await acct.signMessage({ message }) };
}

describe("siwe", () => {
  it("accepts a valid EOA sign-in once, then rejects the replay", async () => {
    const db = await memoryDb();
    const nonce = await issueNonce(db);
    const s = await signed({}, nonce);
    const ok = await verifySiwe(db, { message: s.message, signature: s.signature, domains: [domain], allowedChainIds: [8453] });
    expect(ok).toMatchObject({ address: s.acct.address, walletKind: "eoa" });
    await expect(verifySiwe(db, { message: s.message, signature: s.signature, domains: [domain], allowedChainIds: [8453] })).rejects.toThrow(/Nonce/);
  });

  it("rejects wrong domain, wrong chain, expiry and a forged signature without burning the nonce", async () => {
    const db = await memoryDb();
    const nonce = await issueNonce(db);
    const s = await signed({}, nonce);
    const base = { message: s.message, signature: s.signature, domains: [domain], allowedChainIds: [8453] };
    await expect(verifySiwe(db, { ...base, domains: ["evil.test"] })).rejects.toThrow(/another site/);
    await expect(verifySiwe(db, { ...base, allowedChainIds: [1] })).rejects.toThrow(/not accepted/);
    const other = await signed({}, nonce);
    await expect(verifySiwe(db, { ...base, signature: other.signature })).rejects.toThrow(/does not match/);
    const exp = await signed({ expirationTime: new Date(Date.now() - 1000) }, nonce);
    await expect(verifySiwe(db, { ...base, message: exp.message, signature: exp.signature })).rejects.toThrow(/expired/);
    expect(await verifySiwe(db, base)).toMatchObject({ walletKind: "eoa" }); // nonce still unused
  });

  it("accepts a smart-contract wallet through the chain client (EIP-1271)", async () => {
    const db = await memoryDb();
    const nonce = await issueNonce(db);
    const safe = getAddress("0x" + "5a".repeat(20));
    const message = createSiweMessage({ domain, address: safe, uri: `https://${domain}`, version: "1", chainId: 8453, nonce });
    const fake = { verifyMessage: async ({ address }: { address: string }) => address === safe } as unknown as PublicClient;
    const r = await verifySiwe(db, { message, signature: "0x1234", domains: [domain], allowedChainIds: [8453], clientFor: () => fake });
    expect(r).toMatchObject({ address: safe, walletKind: "1271" });
  });
});

describe("sessions & keys", () => {
  it("creates, reads, revokes and purges sessions", async () => {
    const db = await memoryDb();
    const a = await db.tx((q) => upsertAccountByWallet(q, "0x" + "01".repeat(20)));
    const t = await createSession(db, a.id, 24);
    expect(await sessionAccountId(db, t)).toBe(a.id);
    await revokeSession(db, t);
    expect(await sessionAccountId(db, t)).toBeNull();
    await db.query("update sessions set revoked_at = now() - interval '2 days'");
    expect(await purgeSessions(db)).toBe(1);
  });

  it("keys are stored hashed, checked for scope and model allow-list", async () => {
    const db = await memoryDb();
    const a = await db.tx((q) => upsertAccountByWallet(q, "0x" + "02".repeat(20)));
    const k = await createKey(db, { accountId: a.id, createdBy: a.id, name: "ci", models: ["m1"], scopes: ["inference"], prefix: "vl_", pepper: "pepper-0123456789abc" });
    expect(k.key.startsWith("vl_")).toBe(true);
    expect(JSON.stringify(await db.query("select * from api_keys"), (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(k.key);
    const row = await keyFromRaw(db, k.key, "pepper-0123456789abc");
    expect(row).not.toBe("invalid");
    if (row === "invalid") return;
    expect(() => keyAllows(row, "m1", "inference")).not.toThrow();
    expect(() => keyAllows(row, "m2", "inference")).toThrow(/not allowed/);
    expect(() => keyAllows(row, "m1", "jobs")).toThrow(/scope/);
    expect(await keyFromRaw(db, k.key, "wrong-pepper-0123456")).toBe("invalid");
  });

  it("org roles gate permissions", async () => {
    const db = await memoryDb();
    const owner = await db.tx((q) => upsertAccountByWallet(q, "0x" + "03".repeat(20)));
    const dev = await db.tx((q) => upsertAccountByWallet(q, "0x" + "04".repeat(20)));
    const org = await db.tx((q) => createOrg(q, owner.id, "Acme"));
    await db.query("insert into org_members (org_id, member_id, role) values ($1, $2, 'developer')", [org.id, dev.id]);
    expect(await requirePerm(db, owner.id, org.id, "billing:withdraw")).toBe("owner");
    expect(await requirePerm(db, dev.id, org.id, "keys:write")).toBe("developer");
    await expect(requirePerm(db, dev.id, org.id, "billing:withdraw")).rejects.toThrow(/permission/);
  });
});
