// Outgoing webhooks, signed like Stripe: header `hollow-signature: t=<unix>,v1=<hex hmac_sha256(secret, "<t>.<body>")>`.
import type { Q } from "@hollow/db";
import { enqueue } from "@hollow/queue";
import { hmac, randomId, safeEqualHex } from "@hollow/shared";

export type WebhookEvent = "job.succeeded" | "job.failed" | "deposit.credited" | "withdrawal.ready" | "withdrawal.executed";
export const WEBHOOK_EVENTS: WebhookEvent[] = ["job.succeeded", "job.failed", "deposit.credited", "withdrawal.ready", "withdrawal.executed"];

/** Secret for per-job webhook_url callbacks: stable per account, shown in GET /api/webhooks. */
export const jobWebhookSecret = (serverSecret: string, accountId: string) => "whsec_" + hmac(serverSecret, `job-webhook:${accountId}`);

export const signWebhook = (secret: string, body: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${hmac(secret, `${t}.${body}`)}`;

export function verifyWebhook(secret: string, header: string, body: string, toleranceSec = 300, now = Math.floor(Date.now() / 1000)) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=") as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(now - t) > toleranceSec || !parts.v1) return false;
  return safeEqualHex(parts.v1, hmac(secret, `${t}.${body}`));
}

/** Queue delivery to every subscribed endpoint of the account (plus an optional one-off URL with its secret). */
export async function emitEvent(q: Q, accountId: string, event: WebhookEvent, data: unknown, oneOff?: { url: string; secret: string }) {
  const subs = await q.query<{ id: string; url: string; secret: string }>(
    "select id, url, secret from webhooks where account_id = $1 and active and events @> $2::jsonb", [accountId, JSON.stringify([event])]);
  const id = randomId("evt");
  const payload = { id, type: event, created: Math.floor(Date.now() / 1000), data };
  for (const s of [...subs.map((x) => ({ url: x.url, secret: x.secret, webhookId: x.id })), ...(oneOff ? [oneOff] : [])])
    await enqueue(q, "webhook.deliver", { ...s, payload }, { dedupeKey: `wh:${id}:${s.url}`, maxAttempts: 8 });
}
