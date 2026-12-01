"use client";
import Link from "next/link";
import type { Turn } from "@/lib/chat";
import { Chip, Copy, Money, short } from "./ui/bits";

export function ChatView({ turns, busy, empty }: { turns: Turn[]; busy: boolean; empty?: React.ReactNode }) {
  if (!turns.length) return <div className="p-6 muted">{empty ?? "Send a message to start."}</div>;
  return (
    <ol className="m-0 p-0 grid" style={{ listStyle: "none" }} aria-live="polite" aria-busy={busy}>
      {turns.map((t, i) => (
        <li key={i} className={`grid gap-2 p-5 ${i ? "rule-t" : ""}`}>
          <p className="label" style={{ color: t.role === "user" ? "var(--fg-muted)" : "var(--accent-text)" }}>{t.role === "user" ? "You" : "Model"}</p>
          <p className="whitespace-pre-wrap" style={{ color: "var(--fg-strong)", fontFamily: t.role === "user" ? "var(--font-mono)" : "var(--font-sans)", fontSize: t.role === "user" ? "var(--step-body)" : "1.0625rem", lineHeight: 1.55 }}>
            {t.content}{busy && i === turns.length - 1 && <span className="inline-block w-2 h-4 ml-1 align-middle" style={{ background: "var(--accent-text)", animation: "pulse 1s infinite" }} aria-hidden />}
          </p>
          {t.error && <p role="alert" style={{ color: "var(--bad)" }}>{t.error}</p>}
          {t.role === "assistant" && (t.receipt || t.stopped || t.usage) && (
            <div className="flex flex-wrap items-center gap-2 mt-1" style={{ fontSize: "var(--step-micro)" }}>
              {t.stopped && <Chip tone="warn">stopped · billed for what was delivered</Chip>}
              {t.usage && <Chip>{t.usage.prompt} in · {t.usage.completion} out</Chip>}
              {t.receipt && (t.trial ? <Chip tone="ok">free trial</Chip> : <Chip tone="ok">cost <Money v={t.receipt.cost_micro} /></Chip>)}
              {t.ms !== undefined && <Chip>{(t.ms / 1000).toFixed(2)}s</Chip>}
              {t.receipt?.leaf && <span className="muted">leaf {short(t.receipt.leaf, 10, 6)}</span>}
              {t.receipt?.leaf && <Copy text={t.receipt.leaf} label="Copy leaf" />}
              {t.receipt?.call_id && !t.trial && <Link className="pill pill-sm" href={`/app/logs?call=${t.receipt.call_id}`}>Receipt →</Link>}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
