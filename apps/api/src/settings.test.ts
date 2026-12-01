import { describe, expect, it } from "vitest";
import { signIn, testApp } from "./testkit";

type S = { id: string; current: boolean };

describe("account settings", () => {
  it("renames the account and clears the name", async () => {
    const { app } = await testApp();
    const a = await signIn(app);
    expect((await app.inject({ method: "PATCH", url: "/api/me", headers: { cookie: a.cookie }, payload: { name: "  Research  " } })).statusCode).toBe(200);
    const me = (await app.inject({ method: "GET", url: "/api/me", headers: { cookie: a.cookie } })).json() as { name: string | null; created_at: string };
    expect(me.name).toBe("Research");
    expect(me.created_at).toBeTruthy();
    await app.inject({ method: "PATCH", url: "/api/me", headers: { cookie: a.cookie }, payload: { name: "" } });
    expect(((await app.inject({ method: "GET", url: "/api/me", headers: { cookie: a.cookie } })).json() as { name: string | null }).name).toBeNull();
    expect((await app.inject({ method: "PATCH", url: "/api/me", headers: { cookie: a.cookie }, payload: { name: "x".repeat(61) } })).statusCode).toBe(400);
  });

  it("lists sessions, marks this one, and ends one without touching the others", async () => {
    const { app } = await testApp();
    const first = await signIn(app);
    const second = await signIn(app, first.wallet);
    const other = await signIn(app);

    const list = ((await app.inject({ method: "GET", url: "/api/auth/sessions", headers: { cookie: second.cookie } })).json() as { data: S[] }).data;
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    const older = list.find((s) => !s.current)!;

    // Someone else can't end it.
    expect((await app.inject({ method: "DELETE", url: `/api/auth/sessions/${older.id}`, headers: { cookie: other.cookie } })).statusCode).toBe(404);

    const r = await app.inject({ method: "DELETE", url: `/api/auth/sessions/${older.id}`, headers: { cookie: second.cookie } });
    expect(r.json()).toMatchObject({ ok: true, current: false });
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { cookie: first.cookie } })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { cookie: second.cookie } })).statusCode).toBe(200);

    const mine = ((await app.inject({ method: "GET", url: "/api/auth/sessions", headers: { cookie: second.cookie } })).json() as { data: S[] }).data[0]!;
    const self = await app.inject({ method: "DELETE", url: `/api/auth/sessions/${mine.id}`, headers: { cookie: second.cookie } });
    expect(self.json()).toMatchObject({ current: true });
    expect((await app.inject({ method: "GET", url: "/api/me", headers: { cookie: second.cookie } })).statusCode).toBe(401);
  });
});
