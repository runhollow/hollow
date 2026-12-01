"use client";
// The marketing site's layout primitives: a bordered frame of rows and cells on four columns, display lines that
// rise out of masks, the tile call to action, and the scroll helpers the pinned sections use.
import Link from "next/link";
import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

/** n units of the fluid scale (1 unit = 1px in a 1440 window). */
export const u = (n: number) => `calc(${n} * var(--u))`;

export function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`nf ${className ?? ""}`}>{children}</div>;
}

export function Row({ children, end, className, style }: { children: ReactNode; end?: boolean; className?: string; style?: CSSProperties }) {
  return <div className={`nrow ${end ? "end" : ""} ${className ?? ""}`} style={style}>{children}</div>;
}

export function Cell({ span = 1, flush, className, style, children }: { span?: 1 | 2 | 3 | 4; flush?: boolean; className?: string; style?: CSSProperties; children?: ReactNode }) {
  return <div className={`ncell ${span > 1 ? `s${span}` : ""} ${flush ? "flush" : ""} ${className ?? ""}`} style={style}>{children}</div>;
}

export type Line = string | [string, "r" | "c"];

/** A display heading broken into hand-set lines. Each line sits in a mask and rises in when it enters the screen. */
export function Lines({ as: Tag = "h2", size = "d-xl", lines, id, className, style }: { as?: "h1" | "h2" | "p"; size?: "d-xl" | "d-l" | "d-m"; lines: Line[]; id?: string; className?: string; style?: CSSProperties }) {
  return (
    <Tag id={id} className={`lines ${size} ${className ?? ""}`} style={style}>
      {lines.map((l, i) => {
        const [t, a] = typeof l === "string" ? [l, ""] : l;
        return <span key={i} className={`l ${a}`} style={{ "--i": i } as CSSProperties}><span>{t} </span></span>;
      })}
    </Tag>
  );
}

export function Dash({ className }: { className?: string }) {
  return (
    <div className={`dash ${className ?? ""}`} aria-hidden>
      <div><i style={{ width: u(120) }} /><i style={{ width: u(24) }} /><span style={{ flex: 1 }} /><i style={{ width: u(40) }} /><span style={{ flex: 1 }} /><i style={{ width: u(24) }} /></div>
      <div><span style={{ width: u(200) }} /><i style={{ width: u(40) }} /><span style={{ flex: 1 }} /><i style={{ width: u(120) }} /></div>
    </div>
  );
}

export const ArrowGlyph = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 20 20" className={className} aria-hidden fill="currentColor">
    <rect x="6" y="2" width="12" height="3" /><rect x="15" y="2" width="3" height="12" />
    <rect x="2" y="15" width="3" height="3" /><rect x="6.5" y="10.5" width="3" height="3" /><rect x="11" y="6" width="3" height="3" />
  </svg>
);

export function Tile({ href, caption, label, tall, alt }: { href: string; caption: string; label: string; tall?: boolean; alt?: boolean }) {
  return (
    <Link href={href} className={`tile ${tall ? "tall" : ""} ${alt ? "alt" : ""}`}>
      <span className="t-cap">{caption}</span>
      <ArrowGlyph className="arrow" />
      <span />
      <span className="t-lead">{label}</span>
    </Link>
  );
}

/** Calls back with 0..1 as the element scrolls from its top at the top of the window to its bottom at the bottom. */
export function useScrollProgress(ref: RefObject<HTMLElement | null>, onProgress: (p: number) => void) {
  const cb = useRef(onProgress);
  cb.current = onProgress;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const run = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const span = r.height - innerHeight;
      cb.current(span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0);
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(run); };
    run();
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    return () => { removeEventListener("scroll", on); removeEventListener("resize", on); cancelAnimationFrame(raf); };
  }, [ref]);
}

const TONE: Record<string, string> = { ink: "ink", fog: "fog", accent: "accent", signal: "accent" };

/** Sets the page tone from whichever section is under the middle of the window, so the one page background
 *  (and the fixed header on top of it) tweens as sections come and go. */
export function ThemeTween() {
  useEffect(() => {
    const root = document.getElementById("site");
    if (!root) return;
    let raf = 0;
    const run = () => {
      raf = 0;
      const mid = innerHeight * 0.5;
      let tone = "ink";
      for (const el of root.querySelectorAll<HTMLElement>("[data-tone], main > section[data-theme]")) {
        const r = el.getBoundingClientRect();
        if (r.top <= mid && r.bottom > mid) { tone = TONE[el.dataset.tone ?? el.dataset.theme ?? "ink"] ?? "ink"; break; }
      }
      if (root.dataset.tone !== tone) root.dataset.tone = tone;
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(run); };
    run();
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    const mo = new MutationObserver(on);
    mo.observe(root, { subtree: true, attributes: true, attributeFilter: ["data-tone"], childList: true });
    return () => { removeEventListener("scroll", on); removeEventListener("resize", on); mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return null;
}

/** True on phones and when the visitor asked for less motion: pinned sections lay out in normal flow instead. */
export const flat = () => typeof window !== "undefined" && (matchMedia("(max-width: 767px)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches);
