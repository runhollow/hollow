// Sealed tier: the client encrypts its request to a key that lives inside an attested enclave. The gateway
// only relays ciphertext, so it (and we) never see the prompt or the answer. Billing uses usage numbers signed by
// the enclave key that the hardware vendor's attestation binds to the measured image.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { recoverMessageAddress, type Hex } from "viem";
import { keyAllows } from "@hollow/auth";
import { holdCall, settleCall } from "@hollow/ledger";
import { chatCost, chatHold, chatListCost, withDiscount } from "@hollow/pricing";
import { MOCK_TEE_MEASUREMENT, MOCK_TEE_VENDOR_KEY, type Attestation } from "@hollow/providers";
import { attestationDigest, usageDigest } from "@hollow/shared";
import { privateKeyToAccount } from "viem/accounts";
import type { Ctx } from "../context";
import { route } from "../http";
import { releaseTrial, reserveTrial, resolveCaller } from "../caller";
import { receiptHeaders, receiptJson } from "../chat";
import { ApiError } from "../util";

const B64 = z.string().regex(/^[A-Za-z0-9+/=]+$/).max(4_000_000);

/** Which vendors and enclave images we accept. Dev: the mock TEE's test identity. */
export function trustedTee(ctx: Ctx) {
  return ctx.cfg.MOCK_PROVIDERS ? { vendors: [privateKeyToAccount(MOCK_TEE_VENDOR_KEY).address], measurements: [MOCK_TEE_MEASUREMENT] } : { vendors: [] as Hex[], measurements: [] as Hex[] };
}

export async function checkAttestation(a: Attestation, trust: { vendors: Hex[]; measurements: Hex[] }, maxAgeSec = 24 * 3600) {
  const vendor = await recoverMessageAddress({ message: { raw: attestationDigest(a) }, signature: a.vendorSignature }).catch(() => null);
  if (!vendor || !trust.vendors.includes(vendor)) return "attestation is not signed by a trusted vendor";
  if (!trust.measurements.map((m) => m.toLowerCase()).includes(a.measurement.toLowerCase())) return "enclave image (measurement) is not on the allow-list";
  if (Math.floor(Date.now() / 1000) - a.issuedAt > maxAgeSec) return "attestation is too old";
  return null;
}

export function sealedRoutes(app: FastifyInstance, ctx: Ctx) {
  const attestations = new Map<string, { at: number; a: Attestation }>();
  const attest = async (modelId: string) => {
    const m = await ctx.catalog.get(modelId);
    if (!m || m.tier !== "sealed") throw new ApiError("model_not_found", `"${modelId}" is not a Sealed model`);
    const s = ctx.router.sealedFor(m.routes);
    if (!s) throw new ApiError("model_paused", `${m.id} has no enclave host right now`);
    const hit = attestations.get(m.id);
    if (hit && Date.now() - hit.at < 300_000) return { m, s, a: hit.a };
    const a = await s.adapter.attestation(s.route.model);
    const bad = await checkAttestation(a, trustedTee(ctx));
    if (bad) throw new ApiError("model_paused", `Refusing ${m.id}: ${bad}`);
    attestations.set(m.id, { at: Date.now(), a });
    return { m, s, a };
  };

  route(app, ctx, {
    method: "GET", url: "/v1/sealed/attestation", summary: "The enclave's attestation: encrypt to its public key after verifying it yourself (the SDK does)", tags: ["sealed"], auth: "none",
    query: z.object({ model: z.string() }),
  }, async ({ query }) => {
    const { a } = await attest(query.model);
    return { attestation: a, trusted: trustedTee(ctx), how_to_verify: "recover the signer of attestationDigest(report) from vendorSignature; it must be a trusted vendor, and measurement must be allow-listed" };
  });

  route(app, ctx, {
    method: "POST", url: "/v1/sealed/chat/completions", summary: "Chat with an encrypted request; the reply comes back encrypted to your ephemeral key", tags: ["sealed"], auth: "none",
    body: z.object({ model: z.string(), sealed: z.object({ epk: B64, iv: B64, ct: B64 }), max_tokens: z.number().int().positive().max(32_000).default(1024) }),
  }, async ({ req, reply, body }) => {
    const { m, s, a } = await attest(body.model);
    // we can't read the prompt, so the hold estimates input from the ciphertext size (an upper bound in tokens)
    const estIn = BigInt(Math.ceil((Buffer.byteLength(body.sealed.ct, "base64") - 16) / 2));
    const worst = chatHold(m, estIn, BigInt(body.max_tokens), ctx.cfg.HOLD_MARGIN_BPS);
    const caller = await resolveCaller(ctx, req, reply, { minMicro: worst, trialOk: m.free });
    keyAllows(caller.key, m.id, "inference");
    const discount = caller.accountId ? await ctx.discountFor(caller.accountId) : 0;
    const amount = chatHold(m, estIn, BigInt(body.max_tokens), ctx.cfg.HOLD_MARGIN_BPS, discount);
    await reserveTrial(ctx, caller, false, amount);
    let hold;
    try {
      hold = await holdCall(ctx.db, { accountId: caller.accountId, keyId: caller.keyId, modelId: m.id, priceVersion: m.price.version, kind: "chat", source: caller.source, amount, discountBps: discount });
    } catch (e) {
      await releaseTrial(ctx, caller, amount);
      throw e;
    }

    let out;
    try {
      out = await s.adapter.chat(s.route.model, body.sealed, AbortSignal.timeout(ctx.cfg.UPSTREAM_TIMEOUT_MS));
    } catch {
      await settleCall(ctx.db, hold, { cost: 0n, failed: true }, ctx.billing);
      await releaseTrial(ctx, caller, amount);
      throw new ApiError("upstream_error", "The enclave did not answer. Nothing was charged.");
    }
    // usage must be signed by the attested enclave key, over this exact reply
    const signer = await recoverMessageAddress({ message: { raw: usageDigest(out.usage, out.sealed.ct) }, signature: out.usageSignature }).catch(() => null);
    if (!signer || signer !== a.enclaveSigner) {
      await settleCall(ctx.db, hold, { cost: 0n, failed: true }, ctx.billing);
      await releaseTrial(ctx, caller, amount);
      attestations.delete(m.id);
      throw new ApiError("upstream_error", "The enclave's usage signature did not verify. Nothing was charged.");
    }
    const tokIn = BigInt(out.usage.prompt_tokens), tokOut = BigInt(out.usage.completion_tokens);
    const st = await settleCall(ctx.db, hold, { cost: withDiscount(chatCost(m.price, tokIn, tokOut), discount), listCost: chatListCost(m.price, tokIn, tokOut), tokIn, tokOut, provider: s.adapter.name }, ctx.billing);
    await releaseTrial(ctx, caller, st.held - st.charged);
    reply.headers(receiptHeaders(st));
    return { model: m.id, sealed: out.sealed, usage: out.usage, usage_signature: out.usageSignature, enclave_signer: out.enclaveSigner, hollow: receiptJson(st) };
  });
}
