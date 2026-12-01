import type { Db } from "./db";
import { MIGRATIONS } from "./migrations";
export * from "./db";

export async function migrate(db: Db) {
  await db.query("create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query<{ id: string }>("select id from schema_migrations")).map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.tx(async (q) => {
      for (const stmt of m.sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean)) await q.query(stmt);
      await q.query("insert into schema_migrations (id) values ($1)", [m.id]);
    });
  }
}

/** Fresh migrated in-memory database (tests, local dev). */
export async function memoryDb() {
  const { createPgliteDb } = await import("./db");
  const db = await createPgliteDb("memory");
  await migrate(db);
  return db;
}
