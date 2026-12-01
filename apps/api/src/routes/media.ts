// Media generation is a job: hold the exact price, queue it, the worker generates and settles. Results are
// single-use downloads: the file is deleted from storage the moment it has been delivered.
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { keyAllows } from "@hollow/auth";
import { holdCall } from "@hollow/ledger";
import { mediaCost, mediaUnits, withDiscount } from "@hollow/pricing";
import { enqueue } from "@hollow/queue";
import { randomId } from "@hollow/shared";
import type { Ctx } from "../context";
import { principalOf, route } from "../http";
import { releaseTrial, reserveTrial, resolveCaller } from "../caller";
import { assertPublicUrl } from "../ssrf";
import { ApiError, money, sleep } from "../util";

const Gen = z.object({
  model: z.string(),
  prompt: z.string().min(1).max(4000),
  seconds: z.number().int().min(1).max(30).optional(),
  n: z.number().int().min(1).max(4).optional(),
  webhook_url: z.string().url().max(2000).optional(),
});

type JobRow = { id: string; account_id: string | null; model_id: string; kind: string; status: string; progress: number; mime: string | null; error: string | null; created_at: Date; expires_at: Date | null; storage_key: string | null };

export function mediaRoutes(app: FastifyInstance, ctx: Ctx) {
  const view = (j: JobRow) => ({
    id: j.id, model: j.model_id, kind: j.kind, status: j.status, progress: j.progress, error: j.error, created_at: j.created_at,
    content_url: j.status === "succeeded" ? `/v1/media/jobs/${j.id}/content` : null, content_expires_at: j.status === "succeeded" ? j.expires_at : null,
  });
  // Job ids are 96-bit random capabilities; an account-owned job is also bound to its account.
  const load = async (id: string, accountId: string | null) => {
    const j = await ctx.db.one<JobRow>("select * from media_jobs where id = $1", [id]);
    if (!j || (j.account_id && accountId && j.account_id !== accountId)) throw new ApiError("not_found", "No such job");
    return j;
  };
  const who = async (req: FastifyRequest) => (await principalOf(ctx, req, false))?.accountId ?? null;

  route(app, ctx, { method: "POST", url: "/v1/media/generations", summary: "Start an image, video or audio job (priced per unit, held up front, charged only on success)", tags: ["media"], auth: "none", body: Gen }, async ({ req, reply, body }) => {
    const m = await ctx.catalog.get(body.model);
    if (!m || !["image", "video", "audio"].includes(m.kind)) throw new ApiError("model_not_found", `Media model "${body.model}" does not exist`);
    const units = mediaUnits(m.kind, { seconds: body.seconds, n: body.n });
    const worst = mediaCost(m.price, units);
    const caller = await resolveCaller(ctx, req, reply, { minMicro: worst, trialOk: m.free });
    keyAllows(caller.key, m.id, "jobs");
    if (caller.source === "trial" && !m.free) throw new ApiError("trial_exhausted", "The free trial covers free models only. Connect a wallet for this one.");
    if (caller.source === "trial" && body.webhook_url) throw new ApiError("invalid_request", "Webhooks need an account");
    const media = ctx.router.mediaFor(m.routes);
    if (!media) throw new ApiError("model_paused", `${m.id} has no host right now`);
    // refuse before holding anything if our host account can't pay for the job
    if (media.adapter.affords && !media.adapter.affords(media.route.model, Number(units))) throw new ApiError("model_paused", `${m.id} is temporarily unavailable. Nothing was charged.`);
    if (body.webhook_url) await assertPublicUrl(body.webhook_url, ctx.cfg.NODE_ENV !== "production");

    const discount = caller.accountId ? await ctx.discountFor(caller.accountId) : 0;
    const amount = withDiscount(worst, discount);
    await reserveTrial(ctx, caller, true, amount);
    let hold;
    try {
      hold = await holdCall(ctx.db, { accountId: caller.accountId, keyId: caller.keyId, modelId: m.id, priceVersion: m.price.version, kind: m.kind, source: caller.source, amount, discountBps: discount });
    } catch (e) {
      await releaseTrial(ctx, caller, amount);
      throw e;
    }
    const id = randomId("job");
    await ctx.db.tx(async (q) => {
      await q.query(
        "insert into media_jobs (id, account_id, call_id, model_id, kind, params, status, webhook_url) values ($1,$2,$3,$4,$5,$6,'queued',$7)",
        [id, caller.accountId, hold.callId, m.id, m.kind, JSON.stringify({ prompt: body.prompt, units: Number(units), trialDay: caller.trial?.day ?? null }), body.webhook_url ?? null],
      );
      await enqueue(q, "media.generate", { jobId: id }, { dedupeKey: `media:${id}`, maxAttempts: 3 });
    });
    reply.code(202);
    return { id, call_id: hold.callId, status: "queued", held: money(amount), poll_url: `/v1/media/jobs/${id}`, events_url: `/v1/media/jobs/${id}/events` };
  });

  route(app, ctx, { method: "GET", url: "/v1/media/jobs/:id", summary: "Job status", tags: ["media"], auth: "none" }, async ({ req, params }) => view(await load(params.id, await who(req))));

  route(app, ctx, { method: "GET", url: "/v1/media/jobs/:id/events", summary: "Job progress as server-sent events until it finishes", tags: ["media"], auth: "none" }, async ({ req, reply, params }) => {
    const accountId = await who(req);
    let j = await load(params.id, accountId);
    reply.hijack();
    reply.raw.writeHead(200, { ...Object.fromEntries(Object.entries(reply.getHeaders()).map(([k, v]) => [k, String(v)])), "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
    let last = "";
    const deadline = Date.now() + ctx.cfg.MAX_REQUEST_SECONDS * 1000;
    while (!reply.raw.destroyed && Date.now() < deadline) {
      const s = JSON.stringify(view(j));
      if (s !== last) { reply.raw.write(`event: ${["queued", "running"].includes(j.status) ? "progress" : j.status}\ndata: ${s}\n\n`); last = s; }
      if (!["queued", "running"].includes(j.status)) break;
      await sleep(400);
      j = await load(params.id, accountId);
    }
    reply.raw.end();
    return reply;
  });

  route(app, ctx, { method: "GET", url: "/v1/media/jobs/:id/content", summary: "Download the result. Single use: the file is deleted once delivered.", tags: ["media"], auth: "none" }, async ({ req, reply, params }) => {
    await load(params.id, await who(req));
    const j = await ctx.db.one<{ storage_key: string; mime: string }>(
      "update media_jobs set status = 'delivered' where id = $1 and status = 'succeeded' and (expires_at is null or expires_at > now()) returning storage_key, mime", [params.id]);
    if (!j) throw new ApiError("gone", "This file was already downloaded, has expired, or is not ready");
    const file = await ctx.storage.get(j.storage_key);
    await ctx.storage.delete(j.storage_key);
    if (!file) throw new ApiError("gone", "This file is no longer stored");
    return reply.type(j.mime).header("content-disposition", `attachment; filename="${params.id}.${j.mime.split("/")[1] ?? "bin"}"`).header("cache-control", "no-store").send(file);
  });
}
