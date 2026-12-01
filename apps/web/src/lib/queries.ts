"use client";
// Query hooks, one per endpoint the screens read. Keys start with the org being acted as, so switching
// org invalidates everything at once.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, get, getActingAs } from "./api/client";
import type {
  ApiKey, Activity, AdminOverview, AuditRow, Balance, DeadJob, Epochs, Inflow, AdminDeposit, Ledger, Me, Member, Model, Org,
  PromoCode, Reward, Session, Status, TrialStatus, UsageRow, Webhooks, Withdrawal, List,
} from "./api/types";

const k = (...p: unknown[]) => [getActingAs() ?? "self", ...p];
const retry = (n: number, e: unknown) => !(e instanceof ApiError && [400, 401, 403, 404].includes(e.status)) && n < 2;

// retryOnMount off: a guest (401) must not refetch each time a component mounts, or the shell flips back to
// "pending", unmounts the page, and the page remounts and refetches again in a loop.
export const useMe = () => useQuery({ queryKey: k("me"), queryFn: () => get<Me>("/api/me"), retry, retryOnMount: false, staleTime: 30_000 });
export const useBalance = () => useQuery({ queryKey: k("balance"), queryFn: () => get<Balance>("/api/me/balance"), retry, refetchInterval: 15_000 });
export const useUsage = (days = 30) => useQuery({ queryKey: k("usage", days), queryFn: () => get<List<UsageRow>>(`/api/me/usage?days=${days}`), retry });
export const useActivity = (limit = 50, liveMs: number | false = false) => useQuery({ queryKey: k("activity", limit), queryFn: () => get<List<Activity>>(`/api/me/activity?limit=${limit}`), retry, refetchInterval: liveMs });
export const useLedger = () => useQuery({ queryKey: k("ledger"), queryFn: () => get<Ledger>("/api/me/ledger?limit=200"), retry });
export const useSessions = () => useQuery({ queryKey: k("sessions"), queryFn: () => get<List<Session>>("/api/auth/sessions"), retry });
export const useKeys = () => useQuery({ queryKey: k("keys"), queryFn: () => get<List<ApiKey>>("/api/keys"), retry });
export const useWithdrawals = () => useQuery({ queryKey: k("withdrawals"), queryFn: () => get<List<Withdrawal>>("/api/withdrawals"), retry, refetchInterval: 8_000 });
export const useRewards = () => useQuery({ queryKey: k("rewards"), queryFn: () => get<List<Reward>>("/api/rewards"), retry });
export const useOrgs = () => useQuery({ queryKey: ["orgs"], queryFn: () => get<List<Org>>("/api/orgs"), retry });
export const useMembers = (id: string | null) => useQuery({ queryKey: ["members", id], queryFn: () => get<List<Member>>(`/api/orgs/${id}/members`), enabled: !!id, retry });
export const useWebhooks = () => useQuery({ queryKey: k("webhooks"), queryFn: () => get<Webhooks>("/api/webhooks"), retry });

// public
// An API from before the rename sends the model details as `static` (or `veil`) instead of `hollow`; read either so
// the pages don't crash when the web is deployed before the API, and drop rows that have neither.
type OldModel = Model & { static?: Model["hollow"]; veil?: Model["hollow"] };
export const toHollow = (rows: OldModel[]): Model[] =>
  rows.flatMap((m) => { const d = m.hollow ?? m.static ?? m.veil; return d ? [{ ...m, hollow: d }] : []; });
export const useModels = () => useQuery({ queryKey: ["models"], queryFn: async () => { const r = await get<List<OldModel>>("/v1/models"); return { ...r, data: toHollow(r.data) }; }, staleTime: 60_000 });
export const useStatus = () => useQuery({ queryKey: ["status"], queryFn: () => get<Status>("/_api/status"), refetchInterval: 30_000 });
export const useEpochs = () => useQuery({ queryKey: ["epochs"], queryFn: () => get<Epochs>("/api/epochs?limit=30"), staleTime: 60_000 });
export const useTrialStatus = () => useQuery({ queryKey: ["trial"], queryFn: () => get<TrialStatus>("/api/trial/status") });

// admin
export const useAdminOverview = () => useQuery({ queryKey: ["admin", "overview"], queryFn: () => get<AdminOverview>("/api/admin/overview"), retry, refetchInterval: 20_000 });
export const useAdminDeposits = (status: string) => useQuery({ queryKey: ["admin", "deposits", status], queryFn: () => get<List<AdminDeposit>>(`/api/admin/deposits?status=${status}`), retry });
export const useAdminInflows = () => useQuery({ queryKey: ["admin", "inflows"], queryFn: () => get<List<Inflow>>("/api/admin/inflows"), retry });
export const useAdminDead = () => useQuery({ queryKey: ["admin", "dead"], queryFn: () => get<List<DeadJob>>("/api/admin/queue/dead"), retry });
export const useAdminCodes = () => useQuery({ queryKey: ["admin", "codes"], queryFn: () => get<List<PromoCode>>("/api/admin/codes"), retry });
export const useAdminAudit = () => useQuery({ queryKey: ["admin", "audit"], queryFn: () => get<List<AuditRow>>("/api/admin/audit?limit=200"), retry });

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: string[]) => Promise.all(keys.length ? keys.map((x) => qc.invalidateQueries({ predicate: (q) => q.queryKey.includes(x) })) : [qc.invalidateQueries()]);
}

export type SiteSettings = { ca: string | null; label: string; updated_at: string | null };
/** Public site settings set from /admin: the CA shown in the landing hero. */
export const useSite = () => useQuery({ queryKey: ["site"], queryFn: () => get<SiteSettings>("/api/site"), retry, staleTime: 30_000, refetchInterval: 60_000 });
