"use client";
import { useSyncExternalStore } from "react";

type Toast = { id: number; tone: "ok" | "bad" | "info"; text: string };
let items: Toast[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
let seq = 0;

export function toast(text: string, tone: Toast["tone"] = "info") {
  const id = ++seq;
  items = [...items, { id, tone, text }].slice(-4);
  emit();
  setTimeout(() => { items = items.filter((t) => t.id !== id); emit(); }, tone === "bad" ? 7000 : 4000);
}
export const toastError = (e: unknown) => toast(e instanceof Error ? e.message : String(e), "bad");

export function Toaster() {
  const list = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => items, () => items);
  return (
    <div aria-live="polite" role="status" style={{ position: "fixed", right: "var(--gutter)", bottom: "var(--gutter)", zIndex: 90, display: "grid", gap: 8, maxWidth: 420 }}>
      {list.map((t) => (
        <div key={t.id} data-theme={t.tone === "ok" ? "signal" : "ink"} className="panel" style={{ padding: "0.85rem 1rem", fontSize: "var(--step-small)", borderColor: t.tone === "bad" ? "var(--alert-500)" : undefined, boxShadow: "0 12px 40px -12px rgba(17, 17, 17,.25)" }}>
          {t.tone === "bad" && <span style={{ color: "var(--alert-500)" }}>Error · </span>}
          {t.text}
        </div>
      ))}
    </div>
  );
}
