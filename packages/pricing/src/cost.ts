import { getEncoding, type Tiktoken } from "js-tiktoken";
import { applyDiscount, ceilDiv } from "@hollow/shared";
import type { Model, Price } from "./catalog";

/** Chat cost in micro-USD, rounded up. Prices are micro-USD per 1M tokens. */
export const chatCost = (p: Pick<Price, "inPer1m" | "outPer1m">, tokIn: bigint, tokOut: bigint) => ceilDiv(tokIn * p.inPer1m + tokOut * p.outPer1m, 1_000_000n);
export const chatListCost = (p: Price, tokIn: bigint, tokOut: bigint) =>
  p.listInPer1m == null || p.listOutPer1m == null ? null : chatCost({ inPer1m: p.listInPer1m, outPer1m: p.listOutPer1m }, tokIn, tokOut);
export const mediaCost = (p: Price, units: bigint) => p.unit * units;
export const mediaListCost = (p: Price, units: bigint) => (p.listUnit == null ? null : p.listUnit * units);
export const withDiscount = (cost: bigint, bps: number) => (bps > 0 ? applyDiscount(cost, bps) : cost);

let enc: Tiktoken | null = null;
const tokenizer = () => (enc ??= getEncoding("o200k_base"));

/**
 * Input token estimate for the HOLD only (the charge uses the host's reported usage).
 * A real BPE tokenizer, not chars/4, so non-Latin scripts and code aren't under-held. Images count 1,600 tokens.
 */
export function estimateInputTokens(messages: { role: string; content: unknown }[], tools?: unknown): bigint {
  let n = 0;
  const text = (s: string) => (n += tokenizer().encode(s).length);
  for (const m of messages) {
    n += 4;
    if (typeof m.content === "string") text(m.content);
    else if (Array.isArray(m.content))
      for (const p of m.content as { type?: string; text?: string }[]) p?.type === "text" ? text(p.text ?? "") : (n += 1600);
    else if (m.content != null) text(JSON.stringify(m.content));
    const tc = (m as { tool_calls?: unknown }).tool_calls;
    if (tc) text(JSON.stringify(tc));
  }
  if (tools) text(JSON.stringify(tools));
  return BigInt(n);
}

/** Worst case for a chat call: estimated input plus a margin, and the full output allowance. */
export function chatHold(m: Model, estIn: bigint, maxOut: bigint, marginBps: number, discountBps = 0) {
  const inWithMargin = ceilDiv(estIn * BigInt(10_000 + marginBps), 10_000n);
  return withDiscount(chatCost(m.price, inWithMargin, maxOut), discountBps);
}

export function mediaUnits(kind: string, p: { seconds?: number; n?: number }): bigint {
  if (kind === "video") return BigInt(Math.min(Math.max(Math.round(p.seconds ?? 5), 4), 10));
  if (kind === "image") return BigInt(Math.min(Math.max(Math.round(p.n ?? 1), 1), 4));
  return 1n;
}
