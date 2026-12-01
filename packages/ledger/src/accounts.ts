import { randomUUID } from "node:crypto";
import type { Q } from "@hollow/db";

export type Account = { id: string; kind: "user" | "org"; name: string | null; primary_address: string | null; frozen: boolean; hd_index: bigint | null; created_at?: Date };

/** Find the account that owns a wallet, or create a personal account for it (with its own HD deposit index). */
export async function upsertAccountByWallet(q: Q, address: string, kind: "eoa" | "1271" | "6492" = "eoa"): Promise<Account> {
  const a = address.toLowerCase();
  const found = await q.one<Account>("select acc.* from account_wallets w join accounts acc on acc.id = w.account_id where w.address = $1", [a]);
  if (found) return found;
  const id = randomUUID();
  await q.query("insert into accounts (id, kind, primary_address, hd_index) values ($1, 'user', $2, nextval('hd_index_seq'))", [id, a]);
  const ins = await q.one<{ account_id: string }>(
    "insert into account_wallets (address, account_id, kind) values ($1, $2, $3) on conflict (address) do nothing returning account_id",
    [a, id, kind],
  );
  if (!ins) {
    // lost a race with a concurrent sign-in for the same wallet: drop ours, use theirs
    await q.query("delete from accounts where id = $1", [id]);
    return (await q.one<Account>("select acc.* from account_wallets w join accounts acc on acc.id = w.account_id where w.address = $1", [a]))!;
  }
  return (await q.one<Account>("select * from accounts where id = $1", [id]))!;
}

export async function createOrg(q: Q, ownerId: string, name: string): Promise<Account> {
  const id = randomUUID();
  await q.query("insert into accounts (id, kind, name, hd_index) values ($1, 'org', $2, nextval('hd_index_seq'))", [id, name]);
  await q.query("insert into org_members (org_id, member_id, role) values ($1, $2, 'owner')", [id, ownerId]);
  return (await q.one<Account>("select * from accounts where id = $1", [id]))!;
}

export const getAccount = (q: Q, id: string) => q.one<Account>("select * from accounts where id = $1", [id]);
export const accountByAddress = (q: Q, address: string) =>
  q.one<Account>("select acc.* from account_wallets w join accounts acc on acc.id = w.account_id where w.address = $1", [address.toLowerCase()]);
