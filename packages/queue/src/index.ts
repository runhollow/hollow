// Durable job queue on Postgres (FOR UPDATE SKIP LOCKED). No Redis needed; any number of workers can poll.
// A job whose worker died is picked up again once its lock expires. Handlers must be idempotent.
import type { Db, Q } from "@hollow/db";
import { M, type Logger } from "@hollow/shared";

export type Job<T = Record<string, unknown>> = { id: bigint; queue: string; payload: T; attempts: number; max_attempts: number };
export type Handler = (job: Job<any>) => Promise<void>;

export async function enqueue(q: Q, queue: string, payload: unknown, o: { runAt?: Date; dedupeKey?: string; maxAttempts?: number } = {}) {
  const r = await q.one<{ id: bigint }>(
    `insert into queue_jobs (queue, payload, run_at, dedupe_key, max_attempts) values ($1, $2, coalesce($3::timestamptz, now()), $4, $5)
     on conflict (dedupe_key) do nothing returning id`,
    [queue, JSON.stringify(payload, (_k, v) => (typeof v === "bigint" ? v.toString() : v)), o.runAt ?? null, o.dedupeKey ?? null, o.maxAttempts ?? 5],
  );
  return r?.id ?? null;
}

/** Claim up to n ready jobs (pending, or running with an expired lock) and lock them for lockSeconds. */
export async function claim(db: Db, queues: string[], n: number, lockSeconds: number): Promise<Job[]> {
  return db.query<Job>(
    `update queue_jobs set status = 'running', attempts = attempts + 1, locked_until = now() + ($3 || ' seconds')::interval
     where id in (
       select id from queue_jobs
       where queue = any($1::text[]) and run_at <= now()
         and (status = 'pending' or (status = 'running' and locked_until < now()))
       order by run_at, id for update skip locked limit $2)
     returning id, queue, payload, attempts, max_attempts`,
    [queues, n, String(lockSeconds)],
  );
}

export const complete = (db: Q, id: bigint) => db.query("update queue_jobs set status = 'done', locked_until = null where id = $1", [id]);

/** Retry with exponential backoff, or dead-letter after max_attempts. */
export async function fail(db: Q, job: Job, error: string, retryable = true) {
  const dead = !retryable || job.attempts >= job.max_attempts;
  const delay = Math.min(2 ** job.attempts * 5, 3600);
  await db.query(
    `update queue_jobs set status = $2, last_error = $3, locked_until = null, run_at = now() + ($4 || ' seconds')::interval where id = $1`,
    [job.id, dead ? "dead" : "pending", error.slice(0, 500), String(delay)],
  );
  return dead;
}

export type WorkerOpts = { db: Db; handlers: Record<string, Handler>; concurrency?: number; pollMs?: number; lockSeconds?: number; log?: Logger; signal?: AbortSignal; onDead?: (job: Job, err: string) => Promise<void> };

/** Process one batch. Returns how many jobs ran. Exposed for tests and for cron-style single passes. */
export async function runOnce(o: WorkerOpts): Promise<number> {
  const jobs = await claim(o.db, Object.keys(o.handlers), o.concurrency ?? 4, o.lockSeconds ?? 900);
  await Promise.all(
    jobs.map(async (j) => {
      try {
        await o.handlers[j.queue](j);
        await complete(o.db, j.id);
        M.queue.inc({ queue: j.queue, outcome: "done" });
      } catch (e) {
        const msg = (e as Error)?.message ?? String(e);
        const retryable = (e as { retryable?: boolean }).retryable !== false;
        const dead = await fail(o.db, j, msg, retryable);
        M.queue.inc({ queue: j.queue, outcome: dead ? "dead" : "retry" });
        o.log?.warn("job failed", { queue: j.queue, id: String(j.id), attempts: j.attempts, dead, error: msg });
        if (dead) await o.onDead?.(j, msg);
      }
    }),
  );
  return jobs.length;
}

export async function runWorker(o: WorkerOpts) {
  while (!o.signal?.aborted) {
    const n = await runOnce(o).catch((e) => { o.log?.error("queue poll failed", { error: (e as Error).message }); return 0; });
    if (!n) await new Promise((r) => setTimeout(r, o.pollMs ?? 500));
  }
}
