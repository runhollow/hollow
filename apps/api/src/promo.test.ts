import { describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { hashCode, legacyHashCode, newCode, normalise } from "./routes/promo";
import { signIn, testApp } from "./testkit";

describe("promo codes", () => {
  it("normalises codes so dashes, case and the HOLLOW prefix don't matter", () => {
    const c = newCode();
    expect(c).toMatch(/^HOLLOW-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    // codes from before the rename still match
    expect(hashCode("VEIL-" + c.slice(7))).toBe(hashCode(c));
    expect(hashCode(c)).toBe(hashCode(normalise(c).toLowerCase()));
    expect(hashCode(c)).not.toBe(hashCode(newCode()));
  });

  it("still redeems a code minted before the rename, and still accepts the old session cookie", async () => {
    const adminWallet = privateKeyToAccount(generatePrivateKey());
    const { app, ctx } = await testApp({ ADMIN_ADDRESSES: adminWallet.address });
    const admin = await signIn(app, adminWallet);
    const a = await signIn(app);
    const { code } = (await app.inject({ method: "POST", url: "/api/admin/codes", headers: { cookie: admin.cookie }, payload: { usd: "1" } })).json() as { code: string };
    // store it the way the old build did: old salt, VEIL- prefix
    await ctx.db.query("update promo_codes set hash = $1", [legacyHashCode(code)]);
    const oldCookie = a.cookie.replace("hollow_session=", "veil_session=");
    expect((await app.inject({ method: "GET", url: "/api/me/balance", headers: { cookie: oldCookie } })).statusCode).toBe(200);
    const r = await app.inject({ method: "POST", url: "/api/redeem", headers: { cookie: oldCookie }, payload: { code: "VEIL-" + code.slice(7) } });
    expect(r.statusCode).toBe(200);
  });

  it("mints, redeems once per account, runs out and can be disabled", async () => {
    const adminWallet = privateKeyToAccount(generatePrivateKey());
    const { ctx, app } = await testApp({ ADMIN_ADDRESSES: adminWallet.address });
    const admin = await signIn(app, adminWallet);
    const a = await signIn(app);
    const b = await signIn(app);
    const c = await signIn(app);

    expect((await app.inject({ method: "POST", url: "/api/admin/codes", headers: { cookie: a.cookie }, payload: { usd: "5" } })).statusCode).toBe(403);
    const mint = await app.inject({ method: "POST", url: "/api/admin/codes", headers: { cookie: admin.cookie }, payload: { usd: "2.5", max_uses: 2, note: "launch" } });
    expect(mint.statusCode).toBe(200);
    const { code, id } = mint.json() as { code: string; id: string };
    const stored = await ctx.db.query<{ hash: string }>("select hash from promo_codes");
    expect(stored.map((r) => r.hash)).toEqual([hashCode(code)]);
    expect(JSON.stringify(stored)).not.toContain(normalise(code));

    const redeem = (cookie: string, v = code) => app.inject({ method: "POST", url: "/api/redeem", headers: { cookie }, payload: { code: v } });
    const r1 = await redeem(a.cookie, code.toLowerCase().replace(/-/g, " "));
    expect(r1.statusCode).toBe(200);
    expect((r1.json() as { added: { micro: string } }).added.micro).toBe("2500000");
    const bal = (await app.inject({ method: "GET", url: "/api/me/balance", headers: { cookie: a.cookie } })).json() as { available: { micro: string } };
    expect(bal.available.micro).toBe("2500000");

    expect((await redeem(a.cookie)).statusCode).toBe(409);
    expect((await redeem(b.cookie)).statusCode).toBe(200);
    expect((await redeem(c.cookie)).statusCode).toBe(410);
    expect((await redeem(c.cookie, "HOLLOW-AAAA-BBBB-CCCC")).statusCode).toBe(404);

    const list = (await app.inject({ method: "GET", url: "/api/admin/codes", headers: { cookie: admin.cookie } })).json() as { data: { uses: number; state: string }[] };
    expect(list.data[0]).toMatchObject({ uses: 2, state: "used up" });

    const second = (await app.inject({ method: "POST", url: "/api/admin/codes", headers: { cookie: admin.cookie }, payload: { usd: "1" } })).json() as { code: string; id: string };
    expect((await app.inject({ method: "POST", url: `/api/admin/codes/${second.id}/disable`, headers: { cookie: admin.cookie } })).statusCode).toBe(200);
    expect((await redeem(c.cookie, second.code)).statusCode).toBe(404);
    expect(id).toHaveLength(64);
  });

  it("rate limits guessing", async () => {
    const { app } = await testApp();
    const a = await signIn(app);
    const codes = await Promise.all(Array.from({ length: 8 }, () => app.inject({ method: "POST", url: "/api/redeem", headers: { cookie: a.cookie }, payload: { code: newCode() } })));
    expect(codes.map((r) => r.statusCode)).toContain(429);
  });
});
