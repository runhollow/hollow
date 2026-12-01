"use client";
// /admin: one password, then the site settings the operator edits by hand. Today that is the CA shown in the
// landing hero. The password is checked by the API (scrypt hash in ADMIN_PASSWORD_HASH); this page only holds
// the signed cookie the API sets.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Mark } from "@/components/brand";
import { get, post, put } from "@/lib/api/client";
import type { SiteSettings } from "@/lib/queries";

const CA_RE = /^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/;


export default function Admin() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  useEffect(() => { get<{ admin: boolean }>("/api/site-admin/me").then((r) => setAdmin(r.admin)).catch(() => setAdmin(false)); }, []);
  return (
    <div className="sc ad">
      <header className="ad-h">
        <Link href="/" className="ad-brand"><Mark size={20} /><span>Hollow</span><em>Admin</em></Link>
        {admin && <button type="button" className="ad-link" onClick={() => post("/api/site-admin/logout").finally(() => setAdmin(false))}>Sign out</button>}
      </header>
      <main className="ad-main">
        {admin === null ? <p className="ad-dim">Checking…</p> : admin ? <Settings /> : <Login onIn={() => setAdmin(true)} />}
      </main>
    </div>
  );
}

function Login({ onIn }: { onIn: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!pw || busy) return;
    setBusy(true); setErr(null);
    try { await post("/api/site-admin/login", { password: pw }); setPw(""); onIn(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <form className="ad-card" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <p className="ad-lab">Admin sign-in</p>
      <h1 className="ad-title">Enter the admin password</h1>
      <label htmlFor="ad-pw" className="sr-only">Password</label>
      <input id="ad-pw" type="password" className="ad-in" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus />
      {err && <p className="ad-err" role="alert">{err}</p>}
      <button className="ad-btn" disabled={!pw || busy}>{busy ? "Checking…" : "Sign in"}</button>
      <p className="ad-dim">Five tries a minute. The session lasts 12 hours on this browser.</p>
    </form>
  );
}

function Settings() {
  const qc = useQueryClient();
  const [cur, setCur] = useState<SiteSettings | null>(null);
  const [ca, setCa] = useState("");
  const [label, setLabel] = useState("CA");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get<SiteSettings>("/api/site").then((s) => { setCur(s); setCa(s.ca ?? ""); setLabel(s.label || "CA"); }); }, []);
  const valid = ca.trim() === "" || CA_RE.test(ca.trim());
  const save = async (value: string) => {
    setBusy(true); setMsg(null);
    try {
      const s = await put<SiteSettings>("/api/site-admin/ca", { ca: value.trim(), label: label.trim() || "CA" });
      setCur(s); setCa(s.ca ?? "");
      qc.invalidateQueries({ queryKey: ["site"] });
      setMsg({ ok: true, t: s.ca ? "Saved. The hero shows it now." : "Cleared. The hero shows no CA." });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <div className="ad-card">
      <p className="ad-lab">Landing hero</p>
      <h1 className="ad-title">Contract address</h1>
      <p className="ad-dim">Shown under the hero buttons on the landing page, with a copy button. Leave it empty to hide it.</p>
      <div className="ad-now">
        <span>Now</span>
        <code>{cur ? cur.ca ?? "not set" : "…"}</code>
      </div>
      <label className="ad-lab" htmlFor="ad-label">Label</label>
      <input id="ad-label" className="ad-in" value={label} maxLength={24} onChange={(e) => setLabel(e.target.value)} placeholder="CA" />
      <label className="ad-lab" htmlFor="ad-ca">Address</label>
      <input id="ad-ca" className="ad-in ad-mono" value={ca} onChange={(e) => setCa(e.target.value)} placeholder="0x… or a base58 address" spellCheck={false} autoComplete="off" />
      {!valid && <p className="ad-err">That isn&apos;t a contract address (0x and 40 hex characters, or a base58 address).</p>}
      {msg && <p className={msg.ok ? "ad-ok" : "ad-err"} role="status">{msg.t}</p>}
      <div className="ad-row">
        <button type="button" className="ad-btn" disabled={!valid || busy} onClick={() => save(ca)}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="ad-btn ad-line" disabled={busy || !cur?.ca} onClick={() => save("")}>Clear</button>
        <Link href="/" className="ad-link">View the landing →</Link>
      </div>
    </div>
  );
}
