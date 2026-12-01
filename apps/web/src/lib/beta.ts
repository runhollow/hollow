// Which parts of Hollow are still in beta. Every feature is listed for now. When a feature is finished,
// delete its line here and it loses its Beta tag and notice everywhere (landing cards, console, chat).
export const BETA_FEATURES: Record<string, string> = {
  "/chat": "Chat",
  "/app": "Dashboard",
  "/app/playground": "Playground",
  "/app/models": "Models",
  "/app/media": "Media studio",
  "/app/sealed": "Sealed",
  "/app/credit": "Credit",
  "/app/deposit": "Deposits",
  "/app/withdraw": "Withdrawals",
  "/app/usage": "Usage",
  "/app/rewards": "Stake & rewards",
  "/app/ledger": "Ledger",
  "/app/logs": "Logs",
  "/app/proof": "Proof",
  "/app/keys": "API keys",
  "/app/webhooks": "Webhooks",
  "/app/orgs": "Organizations",
  "/app/settings": "Settings",
  "/app/admin": "Admin",
  "/proof": "Proof",
  "/models": "Models",
  "/docs": "Docs",
  "/try": "Free trial",
};

/** The beta feature a path belongs to (longest matching prefix), or null once that feature is out of beta. */
export function betaFeature(path: string | null | undefined): string | null {
  if (!path) return null;
  const clean = path.split(/[?#]/)[0]!.replace(/\/+$/, "") || "/";
  let best: string | null = null;
  for (const p of Object.keys(BETA_FEATURES)) {
    if ((clean === p || clean.startsWith(p + "/")) && (!best || p.length > best.length)) best = p;
  }
  return best ? BETA_FEATURES[best]! : null;
}
