import { describe, expect, it } from "vitest";
import { memoryDb } from "./index";

describe("db", () => {
  it("migrates and returns int8 as bigint", async () => {
    const db = await memoryDb();
    const r = await db.one<{ n: bigint }>("select 9007199254740993::int8 as n");
    expect(r!.n).toBe(9007199254740993n);
    expect((await db.one<{ n: bigint }>("select 5::int8 as n"))!.n).toBe(5n); // small values too, not just unsafe ones
    await db.close();
  });

  it("rolls back a failed transaction", async () => {
    const db = await memoryDb();
    await expect(
      db.tx(async (q) => {
        await q.query("insert into feature_flags (key, value) values ('a', '1')");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.query("select * from feature_flags")).toHaveLength(0);
    await db.close();
  });
});
