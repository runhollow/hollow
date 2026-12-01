// Background jobs: media generation, webhook delivery and housekeeping. Every handler is idempotent, because a
// job whose worker died is handed to another worker once its lock expires.
import type { Db } from "@hollow/db";
import { releaseStaleHolds, settleCall, type BillingCtx, type Hold } from "@hollow/ledger";
import type { MediaKind, ProviderRouter } from "@hollow/providers";
import { enqueue, type Handler } from "@hollow/queue";
import { purgeSessions } from "@hollow/auth";
import type { Config, Logger } from "@hollow/shared";
import { assertPublicUrl, emitEvent, jobWebhookSecret, signWebhook, type BlobStorage } from "@hollow/app-api";

export type WorkerDeps = { db: Db; cfg: Config; router: ProviderRouter; storage: BlobStorage; log: Logger; billing: BillingCtx; fetch?: typeof fetch };

type JobRow = { id: string; account_id: string | null; call_id: string; model_id: string; kind: MediaKind; params: { prompt: string; units: number; trialDay: string | null }; status: string; webhook_url: string | null };

/** Unclaimed results are deleted after this long. */
const RESULT_TTL_MINUTES = 60;

export function workerHandlers(d: WorkerDeps): Record<string, Handler> {
  const { db, cfg, router, storage, log, billing } = d;
  const doFetch = d.fetch ?? fetch;

  const holdOf = async (callId: string): Promise<Hold> => {
    const c = (await db.one<{ id: string; account_id: string | null; key_id: string | null; held_micro: bigint; model_id: string; price_version: number }>(
      "select id, account_id, key_id, held_micro, model_id, price_version from calls where id = $1", [callId]))!;
    return { callId: c.id, accountId: c.account_id, keyId: c.key_id, held: c.held_micro, modelId: c.model_id, priceVersion: c.price_version };
  };
  const refundTrial = async (j: JobRow, unused: bigint) => {
    if (!j.account_id && j.params.trialDay && unused > 0n)
      await db.query("update trial_budget set spent_micro = greatest(0, spent_micro - $2) where day = $1", [j.params.trialDay, unused]);
  };
  const notify = async (j: JobRow, event: "job.succeeded" | "job.failed", data: Record<string, unknown>) => {
    if (!j.account_id) return;
    await db.tx((q) => emitEvent(q, j.account_id!, event, { job_id: j.id, model: j.model_id, ...data }, j.webhook_url ? { url: j.webhook_url, secret: jobWebhookSecret(cfg.SESSION_SECRET, j.account_id!) } : undefined));
  };

  return {
    "media.generate": async (job) => {
      const j = await db.one<JobRow>("select * from media_jobs where id = $1", [job.payload.jobId]);
      if (!j || !["queued", "running"].includes(j.status)) return; // already finished by an earlier attempt
      const media = router.mediaFor([...(await db.one<{ routes: string[] }>("select routes from models where id = $1", [j.model_id]))!.routes]);
      await db.query("update media_jobs set status = 'running' where id = $1", [j.id]);
      const hold = await holdOf(j.call_id);

      const fail = async (msg: string) => {
        const s = await settleCall(db, hold, { cost: 0n, failed: true }, billing); // nothing delivered: charge 0
        await refundTrial(j, s.held);
        await db.query("update media_jobs set status = 'failed', error = $2 where id = $1", [j.id, msg.slice(0, 300)]);
        await notify(j, "job.failed", { error: msg });
      };
      if (!media) return fail("No host for this model right now. Nothing was charged.");

      let lastWrite = 0;
      try {
        const out = await media.adapter.generate(media.route.model, j.kind, j.params.prompt, j.params.units, (pct) => {
          if (Date.now() - lastWrite < 500 && pct < 100) return;
          lastWrite = Date.now();
          void db.query("update media_jobs set progress = $2 where id = $1 and progress < $2", [j.id, pct]);
        }, AbortSignal.timeout(cfg.MAX_REQUEST_SECONDS * 1000 * 2));
        await storage.put(j.id, out.file, out.mime);
        const s = await settleCall(db, hold, { cost: hold.held, units: BigInt(j.params.units), provider: media.adapter.name }, billing);
        await refundTrial(j, s.held - s.charged);
        await db.query(
          `update media_jobs set status = 'succeeded', progress = 100, storage_key = $2, mime = $3, expires_at = now() + interval '${RESULT_TTL_MINUTES} minutes' where id = $1 and status = 'running'`,
          [j.id, j.id, out.mime]);
        await notify(j, "job.succeeded", { content_url: `/v1/media/jobs/${j.id}/content` });
      } catch (e) {
        const err = e as Error & { retryable?: boolean };
        if (err.retryable && job.attempts < job.max_attempts) throw err; // another attempt (maybe on another worker)
        await fail(err.message || "The media host failed. Nothing was charged.");
      }
    },

    "webhook.deliver": async (job) => {
      const p = job.payload as { url: string; secret: string; payload: unknown; webhookId?: string };
      await assertPublicUrl(p.url, cfg.NODE_ENV !== "production"); // re-check at send time (DNS may have changed)
      const body = JSON.stringify(p.payload);
      const r = await doFetch(p.url, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(cfg.WEBHOOK_TIMEOUT_MS),
        headers: { "content-type": "application/json", "user-agent": `${cfg.PROJECT_NAME}-Webhooks/1`, "hollow-signature": signWebhook(p.secret, body) },
        body,
      }).catch((e) => { throw new Error(`webhook unreachable: ${(e as Error).message}`); });
      if (r.status < 200 || r.status >= 300) throw new Error(`webhook answered ${r.status}`);
    },

    "maintenance": async () => {
      const expired = await db.query<{ id: string; storage_key: string }>(
        "update media_jobs set status = 'expired' where status = 'succeeded' and expires_at < now() returning id, storage_key");
      for (const e of expired) await storage.delete(e.storage_key);
      const stale = await releaseStaleHolds(db, cfg.MAX_REQUEST_SECONDS * 2, billing);
      const sessions = await purgeSessions(db);
      await db.query("delete from rate_buckets where updated_at < now() - interval '1 hour'");
      await db.query("delete from trial_usage where day < to_char(now() - interval '2 days', 'YYYY-MM-DD')");
      await db.query("delete from pow_challenges where expires_at < now()");
      // a media prompt is only needed while the job runs: drop it once the job is finished
      await db.query("update media_jobs set params = params - 'prompt' where status in ('delivered','expired','failed') and params ? 'prompt'");
      await db.query("delete from queue_jobs where status = 'done' and created_at < now() - interval '7 days'");
      for (const a of Object.values(router.mediaAdapters)) await a.refreshBalance?.().catch(() => {});
      if (expired.length || stale || sessions) log.info("maintenance", { expiredResults: expired.length, staleHolds: stale, sessions });
    },
  };
}

/** Enqueue the periodic jobs (deduped per time slot, so many workers can all call this). */
export async function scheduleRecurring(db: Db, cfg: Config, now = Date.now()) {
  await enqueue(db, "maintenance", {}, { dedupeKey: `maintenance:${Math.floor(now / 300_000)}` });
  await enqueue(db, "epoch.build", {}, { dedupeKey: `epoch.build:${Math.floor(now / 1000 / Math.min(cfg.EPOCH_SECONDS, 3600))}` });
}
