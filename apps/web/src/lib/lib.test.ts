import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import fixtures from "./api/fixtures.json";
import { leadingZeroBits, solve } from "./pow";
import { SseParser } from "./sse";

describe("proof of work", () => {
  it("counts leading zero bits like the server does", () => {
    expect(leadingZeroBits(new Uint8Array([0, 0x0f]))).toBe(12);
    expect(leadingZeroBits(new Uint8Array([0x80]))).toBe(0);
    expect(leadingZeroBits(new Uint8Array([0x01]))).toBe(7);
  });
  it("finds a nonce the server would accept", async () => {
    const salt = "dadd369ca58a24cbdc00eb970cf2ba51";
    const nonce = await solve(salt, 10);
    const hex = createHash("sha256").update(salt + nonce).digest("hex");
    expect(parseInt(hex.slice(0, 3), 16) >> 2).toBe(0); // first 10 bits are zero
  });
});

describe("chat stream parser", () => {
  it("reads text, usage, the receipt comment and [DONE] from a real stream, in any chunking", () => {
    const body = fixtures.chatStream.body;
    for (const size of [1, 7, 64, body.length]) {
      const p = new SseParser();
      const ev = [];
      for (let i = 0; i < body.length; i += size) ev.push(...p.push(body.slice(i, i + size)));
      expect(ev.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("")).toBe("echo: hello");
      expect(ev.find((e) => e.type === "usage")).toEqual({ type: "usage", prompt: 6, completion: 2 });
      const r = ev.find((e) => e.type === "receipt") as { receipt: { cost_micro: string; leaf: string } };
      expect(r.receipt.cost_micro).toBe("1");
      expect(r.receipt.leaf).toMatch(/^0x[0-9a-f]{64}$/);
      expect(ev.at(-1)).toEqual({ type: "done" });
    }
  });
  it("surfaces a mid-stream error chunk", () => {
    const p = new SseParser();
    const ev = p.push('data: {"error":{"message":"The model host stopped mid-answer."}}\n\n');
    expect(ev).toEqual([{ type: "error", message: "The model host stopped mid-answer." }]);
  });
});

describe("toHollow", () => {
  it("reads model details sent under the old names and drops rows without any", async () => {
    const { toHollow } = await import("./queries");
    const d = { kind: "chat" } as never;
    const rows = toHollow([{ id: "a", hollow: d }, { id: "b", static: d }, { id: "c", veil: d }, { id: "d" }] as never);
    expect(rows.map((m) => [m.id, m.hollow])).toEqual([["a", d], ["b", d], ["c", d]]);
  });
});
