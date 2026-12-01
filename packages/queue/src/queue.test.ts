import { describe, expect, it } from "vitest";
import { memoryDb } from "@hollow/db";
import { claim, enqueue, runOnce } from "./index";

describe("queue", () => {
  it("dedupes, runs, retries with backoff and dead-letters", async () => {
    const db = await memoryDb();
    expect(await enqueue(db, "a", { x: 1 }, { dedupeKey: "k", maxAttempts: 2 })).not.toBeNull();
    expect(await enqueue(db, "a", { x: 1 }, { dedupeKey: "k" })).toBeNull();
    let calls = 0;
    const handlers = { a: async () => { calls++; throw new Error("nope"); } };
    expect(await runOnce({ db, handlers })).toBe(1);
    await db.query("update queue_jobs set run_at = now()"); // skip the backoff
    expect(await runOnce({ db, handlers })).toBe(1);
    expect(calls).toBe(2);
    const row = await db.one<{ status: string; last_error: string }>("select status, last_error from queue_jobs");
    expect(row).toMatchObject({ status: "dead", last_error: "nope" });
  });

  it("re-claims a job whose worker died (lock expired), exactly once per expiry", async () => {
    const db = await memoryDb();
    await enqueue(db, "b", {});
    const first = await claim(db, ["b"], 5, 60);
    expect(first).toHaveLength(1);
    expect(await claim(db, ["b"], 5, 60)).toHaveLength(0); // still locked
    await db.query("update queue_jobs set locked_until = now() - interval '1 second'");
    const again = await claim(db, ["b"], 5, 60);
    expect(again).toHaveLength(1);
    expect(again[0].attempts).toBe(2);
  });
});
