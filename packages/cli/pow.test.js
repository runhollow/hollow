// node --test packages/cli
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { leadingZeroBits, solve } from "./pow.js";

test("leadingZeroBits counts zero bits from the front", () => {
  assert.equal(leadingZeroBits(Buffer.from([0xff])), 0);
  assert.equal(leadingZeroBits(Buffer.from([0x01])), 7);
  assert.equal(leadingZeroBits(Buffer.from([0x00, 0x10])), 11);
  assert.equal(leadingZeroBits(Buffer.from([0x00, 0x00])), 16);
});

test("solve finds a nonce that meets the difficulty", () => {
  const nonce = solve("salt", 12);
  assert.ok(leadingZeroBits(createHash("sha256").update("salt" + nonce).digest()) >= 12);
});
