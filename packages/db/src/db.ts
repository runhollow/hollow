// One tiny SQL interface over two drivers: real Postgres (pg) in production, embedded Postgres (PGlite) for dev/tests.
// Same SQL, same $1 placeholders. int8 columns come back as bigint from both drivers.
import { PGlite, types as pgliteTypes } from "@electric-sql/pglite";
import pg from "pg";
import { mkdirSync } from "node:fs";

export interface Q {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
}
export interface Db extends Q {
  /** Runs fn in one transaction. Row locks (SELECT … FOR UPDATE) inside fn are what make money safe under concurrency. */
  tx<T>(fn: (q: Q) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly driver: "pg" | "pglite";
}

const toParam = (v: unknown) => (typeof v === "bigint" ? v.toString() : v instanceof Date ? v.toISOString() : v);
const params = (p?: unknown[]) => (p ?? []).map(toParam);

/** Promise mutex: PGlite has a single connection, so top-level work must not interleave with an open transaction. */
class Mutex {
  private last = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.last.then(fn);
    this.last = r.then(() => undefined, () => undefined);
    return r;
  }
}

export async function createPgliteDb(dir = "memory"): Promise<Db> {
  if (dir !== "memory") mkdirSync(dir, { recursive: true }); // PGlite does not create parent folders
  // options object form: PGlite ignores the second argument when the first (dataDir) is undefined
  const lite = new PGlite({ ...(dir === "memory" ? {} : { dataDir: dir }), parsers: { [pgliteTypes.INT8]: (v: string) => BigInt(v) } });
  await lite.waitReady;
  const m = new Mutex();
  const wrap = (exec: (s: string, p: unknown[]) => Promise<{ rows: unknown[] }>): Q => ({
    query: async <T>(s: string, p?: unknown[]) => (await exec(s, params(p))).rows as T[],
    one: async <T>(s: string, p?: unknown[]) => (await exec(s, params(p))).rows[0] as T | undefined,
  });
  const top = wrap((s, p) => m.run(() => lite.query(s, p)));
  return {
    driver: "pglite",
    ...top,
    tx: (fn) => m.run(() => lite.transaction((t) => fn(wrap((s, p) => t.query(s, p))))),
    close: () => lite.close(),
  };
}

export function createPgDb(url: string, max = 10): Db {
  pg.types.setTypeParser(20, (v) => BigInt(v));
  const pool = new pg.Pool({ connectionString: url, max });
  const wrap = (c: { query: (s: string, p: unknown[]) => Promise<{ rows: unknown[] }> }): Q => ({
    query: async <T>(s: string, p?: unknown[]) => (await c.query(s, params(p))).rows as T[],
    one: async <T>(s: string, p?: unknown[]) => (await c.query(s, params(p))).rows[0] as T | undefined,
  });
  return {
    driver: "pg",
    ...wrap(pool),
    async tx(fn) {
      // Retry on deadlock / serialization failure: the whole fn is re-run, so it must only touch the DB.
      for (let attempt = 0; ; attempt++) {
        const c = await pool.connect();
        try {
          await c.query("begin");
          const r = await fn(wrap(c));
          await c.query("commit");
          return r;
        } catch (e) {
          await c.query("rollback").catch(() => {});
          const code = (e as { code?: string }).code;
          if ((code === "40001" || code === "40P01") && attempt < 3) continue;
          throw e;
        } finally {
          c.release();
        }
      }
    },
    close: () => pool.end(),
  };
}

export async function createDb(cfg: { DATABASE_URL: string; PGLITE_DIR: string }): Promise<Db> {
  return cfg.DATABASE_URL ? createPgDb(cfg.DATABASE_URL) : createPgliteDb(cfg.PGLITE_DIR);
}

export const big = (v: unknown): bigint => (v == null ? 0n : typeof v === "bigint" ? v : BigInt(v as string | number));
