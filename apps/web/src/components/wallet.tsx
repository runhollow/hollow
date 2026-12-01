"use client";
// Connect a wallet, then sign in with SIWE. No third-party modal: one dialog in Hollow's own style.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect, useSignMessage } from "wagmi";
import { UserRejectedRequestError } from "viem";
import { ApiError, post } from "@/lib/api/client";
import { signIn, SiweSetupError } from "@/lib/siwe";
import { DEV_WALLET_FLAG } from "@/lib/wagmi";
import { Dialog } from "./ui/dialog";
import { short } from "./ui/bits";
import { toast } from "./ui/toast";

export function explain(e: unknown): string {
  if (e instanceof UserRejectedRequestError || (e as { name?: string })?.name === "UserRejectedRequestError" || /rejected|denied/i.test(String((e as Error)?.message))) return "You declined the signature. Nothing was sent.";
  if (e instanceof SiweSetupError) return e.message;
  if (e instanceof ApiError) {
    if (/nonce/i.test(e.message)) return "That sign-in request expired. Try again; you'll get a fresh one.";
    if (/chain/i.test(e.message)) return `${e.message} Switch your wallet to a supported network.`;
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export function SignInFlow({ onDone }: { onDone?: () => void }) {
  const conn = useConnection();
  const { mutateAsync: signMessage } = useSignMessage();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function doSignIn() {
    if (!conn.address) return;
    setErr(null); setBusy("sign");
    try {
      await signIn(conn.address, conn.chainId, (message) => signMessage({ message }));
      await qc.invalidateQueries();
      toast("Signed in.", "ok");
      onDone?.();
    } catch (e) { setErr(explain(e)); } finally { setBusy(null); }
  }

  if (!conn.isConnected) {
    return (
      <div className="grid gap-3">
        <p className="muted">Step 1 of 2. Connect the wallet you'll pay from. Hollow never asks for a seed phrase or a transaction to sign in.</p>
        <ConnectorList />
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      <p className="muted">Step 2 of 2. Sign a message to prove you hold <span className="text-strong num">{short(conn.address!, 6, 4)}</span>. It costs nothing and sends no transaction.</p>
      <button className="pill pill-lg pill-primary" onClick={doSignIn} disabled={busy === "sign"}>{busy === "sign" ? "Waiting for your wallet…" : "Sign in with wallet"}</button>
      {err && <p role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
    </div>
  );
}

// The wallets this browser offers. Connecting only; signing in is a separate step.
export function ConnectorList({ onConnected }: { onConnected?: () => void }) {
  const connectors = useConnectors();
  const connect = useConnect();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const list = connectors.filter((c) => c.type === "injected" || c.type === "mock");
  return (
    <div className="grid gap-3">
      {list.length === 0 && <p className="text-strong">No browser wallet found. Install one (for example MetaMask or Rabby), then reload.</p>}
      {list.map((c) => (
        <button key={c.uid} className="pill pill-lg justify-between" style={{ width: "100%" }} disabled={busy === c.uid}
          onClick={async () => { setErr(null); setBusy(c.uid); try { await connect.mutateAsync({ connector: c }); if (c.type === "mock") localStorage.setItem(DEV_WALLET_FLAG, "1"); onConnected?.(); } catch (e) { setErr(explain(e)); } finally { setBusy(null); } }}>
          <span>{c.type === "mock" ? "Dev wallet · Hardhat #0 (local only)" : c.name === "Injected" ? "Browser wallet" : c.name}</span>
          <span className="arrow">{busy === c.uid ? "Opening…" : "→"}</span>
        </button>
      ))}
      {err && <p role="alert" style={{ color: "var(--bad)" }}>{err}</p>}
    </div>
  );
}

// For signed-in pages that need a wallet for a transaction: a button that opens the connector list.
export function ConnectWalletButton({ label = "Connect wallet", className = "pill pill-sm" }: { label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>{label}</button>
      <Dialog open={open} onOpenChange={setOpen} title="Connect a wallet">
        <div className="grid gap-3">
          <p className="muted">You stay signed in. The wallet is only needed to send this transaction; use one linked to this account.</p>
          <ConnectorList onConnected={() => setOpen(false)} />
        </div>
      </Dialog>
    </>
  );
}

export function SignInDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Sign in">
      <SignInFlow onDone={() => onOpenChange(false)} />
    </Dialog>
  );
}

export function useSignOut() {
  const qc = useQueryClient();
  const { mutateAsync: disconnect } = useDisconnect();
  return async (everywhere = false) => {
    await post(everywhere ? "/api/auth/logout-all" : "/api/auth/logout").catch(() => {});
    await disconnect().catch(() => {});
    localStorage.removeItem(DEV_WALLET_FLAG);
    qc.clear();
    window.location.href = "/";
  };
}
