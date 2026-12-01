"use client";
// Small shared pieces: money, addresses, copy, status chips, labels, states, crosshairs.
import { useState, type ReactNode } from "react";
import { formatMicro, type ApiMoney } from "@/lib/money";
import { ApiError } from "@/lib/api/client";

export function Money({ v, compact, className }: { v: ApiMoney | string | bigint | null | undefined; compact?: boolean; className?: string }) {
  return <span className={`num ${className ?? ""}`} title={compact ? formatMicro(v) : undefined}>{formatMicro(v, { compact })}</span>;
}

export const short = (s: string, a = 6, b = 4) => (s.length > a + b + 1 ? `${s.slice(0, a)}…${b > 0 ? s.slice(-b) : ""}` : s);

export function Copy({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={`pill pill-sm ${className ?? ""}`} onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400); }} aria-label={`${label}: ${short(text, 10, 6)}`}>
      {done ? "Copied ✓" : label}
    </button>
  );
}

export function Hash({ v, href, a = 6, b = 4 }: { v: string; href?: string | null; a?: number; b?: number }) {
  const inner = <span className="num" title={v}>{short(v, a, b)}</span>;
  return href ? <a href={href} target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-4 hover:text-strong">{inner}</a> : inner;
}

export function Chip({ tone, children, live }: { tone?: "ok" | "warn" | "bad"; children: ReactNode; live?: boolean }) {
  return <span className="chip" data-tone={tone}>{live !== undefined && <span className={`dot ${live ? "live" : ""}`} aria-hidden />}{children}</span>;
}

const STATUS_TONE: Record<string, "ok" | "warn" | "bad"> = {
  settled: "ok", succeeded: "ok", completed: "ok", ready: "ok", anchored: "ok", credited: "ok", claimed: "ok", built: "ok", active: "ok",
  pending: "warn", queued: "warn", running: "warn", signing: "warn", submitted: "warn", open: "warn", review: "warn", held: "warn",
  failed: "bad", expired: "bad", refunded: "warn", orphaned: "bad", rejected: "bad", revoked: "bad", dead: "bad",
};
export const StatusChip = ({ s }: { s: string }) => <Chip tone={STATUS_TONE[s]}>{s}</Chip>;

export function Label({ idx, children, className }: { idx?: string; children: ReactNode; className?: string }) {
  return <p className={`label ${className ?? ""}`}>{idx && <span className="idx">[{idx}]</span>}{children}</p>;
}

export function Cross({ x, y }: { x: string; y: string }) {
  return <span className="cross" style={{ left: x, top: y }} aria-hidden />;
}

/** Four crosshairs on the corners of the nearest positioned parent. */
export const Corners = () => (<><Cross x="0" y="0" /><Cross x="100%" y="0" /><Cross x="0" y="100%" /><Cross x="100%" y="100%" /></>);

export function Skeleton({ h = 16, w = "100%", className }: { h?: number | string; w?: number | string; className?: string }) {
  return <div className={`skeleton ${className ?? ""}`} style={{ height: h, width: w }} aria-hidden />;
}

export function Rows({ n = 4, h = 36 }: { n?: number; h?: number }) {
  return <div className="grid gap-2 p-4" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <Skeleton key={i} h={h} />)}</div>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid place-items-start gap-3 p-8">
      <p className="text-strong" style={{ fontFamily: "var(--font-sans)", fontSize: "1.125rem" }}>{title}</p>
      {children && <div className="muted max-w-[52ch]">{children}</div>}
      {action}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  const msg = e?.isAuth ? "Your session ended. Sign in again to continue." : error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div className="grid gap-3 p-6" role="alert">
      <p style={{ color: "var(--bad)" }}>{e ? `${e.status} · ${e.code}` : "Error"}</p>
      <p className="text-strong">{msg}</p>
      <div className="flex gap-2">
        {e?.isAuth ? <a className="pill pill-sm pill-primary" href={`/signin?next=${encodeURIComponent(typeof window !== "undefined" ? window.location.pathname : "/app")}`}>Sign in</a> : null}
        {retry && <button className="pill pill-sm" onClick={retry}>Try again</button>}
      </div>
    </div>
  );
}

export function Panel({ title, aside, children, className, pad = true }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={`panel ${className ?? ""}`}>
      {(title || aside) && <header className="panel-h"><h2 className="label" style={{ color: "var(--fg-strong)" }}>{title}</h2>{aside}</header>}
      <div className={pad ? "panel-b" : ""}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: "ok" | "warn" | "bad" }) {
  return (
    <div className="grid gap-2 p-5">
      <p className="label" style={{ color: "var(--fg-muted)" }}>{label}</p>
      <p className="num" style={{ fontFamily: "var(--font-sans)", fontSize: "clamp(1.6rem, 1.2rem + 1.2vw, 2.4rem)", letterSpacing: "-0.03em", lineHeight: 1, color: tone ? `var(--${tone})` : "var(--fg-strong)" }}>{value}</p>
      {sub && <p className="muted" style={{ fontSize: "var(--step-micro)" }}>{sub}</p>}
    </div>
  );
}

export const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const ago = (iso: string | null | undefined) => {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};
