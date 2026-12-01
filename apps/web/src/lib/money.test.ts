import { describe, expect, it } from "vitest";
import { formatMicro, formatTokens, microFrom, parseUsdToMicro, perMillion } from "./money";

describe("money (bigint micro-USD, never floats)", () => {
  it("formats zero, one micro, cents and large values exactly", () => {
    expect(formatMicro(0n)).toBe("$0.00");
    expect(formatMicro(1n)).toBe("$0.000001");
    expect(formatMicro(1_230_000n)).toBe("$1.23");
    expect(formatMicro(12n)).toBe("$0.000012");
    expect(formatMicro(25_000_000n)).toBe("$25.00");
    expect(formatMicro(-4_000n)).toBe("−$0.004");
    // above 2^53 micro: a float would round this
    expect(formatMicro(9_007_199_254_740_993n)).toBe("$9,007,199,254.740993");
  });
  it("can show a compact two-decimal form that says when it rounded", () => {
    expect(formatMicro(12n, { compact: true })).toBe("<$0.01");
    expect(formatMicro(1_239_999n, { compact: true })).toBe("$1.23");
    expect(formatMicro(0n, { compact: true })).toBe("$0.00");
  });
  it("reads the API's money objects and plain micro strings", () => {
    expect(microFrom({ micro: "25000000", usd: 25 })).toBe(25_000_000n);
    expect(microFrom("12")).toBe(12n);
    expect(microFrom(null)).toBe(0n);
  });
  it("parses typed USD into micro without floats, and refuses junk", () => {
    expect(parseUsdToMicro("1")).toBe(1_000_000n);
    expect(parseUsdToMicro("0.000001")).toBe(1n);
    expect(parseUsdToMicro(" 12.5 ")).toBe(12_500_000n);
    expect(parseUsdToMicro("1.0000001")).toBeNull();
    expect(parseUsdToMicro("-1")).toBeNull();
    expect(parseUsdToMicro("abc")).toBeNull();
    expect(parseUsdToMicro("")).toBeNull();
  });
  it("formats token counts and per-unit prices", () => {
    expect(formatTokens("1234567")).toBe("1,234,567");
    expect(perMillion(2.4)).toBe("$2.40");
    expect(perMillion(0.12)).toBe("$0.12");
    expect(perMillion(0.004)).toBe("$0.004");
    expect(perMillion(0.006)).toBe("$0.006");
    expect(perMillion(24)).toBe("$24.00");
  });
});
