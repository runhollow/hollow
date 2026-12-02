"use client";
// Launch cards for X (1600x900) in the black landing's look. To re-render: copy to apps/web/src/app/brandtmp/page.tsx,
// run the web dev server, screenshot /brandtmp?p=L-B01 (etc.) at 1600x900 with headless Chrome, then delete the route.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Mark } from "@/components/brand";

const CA = "in the caption ↓"; // the address goes in the post text, so the card never goes stale
type Card = { k: string; h: [string, string?]; sub?: string; strike?: string[]; code?: string[]; ca?: boolean; stats?: [string, string][] };
const CARDS: Record<string, Card> = {
  "L-B01": { k: "Coming to Elysium", h: ["Ask any model.", "Stay nameless."] },
  "L-B02": { k: "The problem", h: ["Your prompt", "is not alone."], sub: "Every AI call carries your IP, your key, often your wallet. Hollow keeps them at the gateway." },
  "L-B03": { k: "Stripped before the host", h: ["The host", "gets the prompt."], strike: ["IP address", "API key", "Wallet", "User field", "Headers"] },
  "L-B04": { k: "One door", h: ["23 models.", "10 labs."], stats: [["17", "chat"], ["3", "image"], ["2", "video"], ["1", "music"]] },
  "L-B05": { k: "Already working", h: ["Product first.", "Token second."], sub: "Chat, API, desktop and Android apps, and a CLI. Live today at runhollow.xyz." },
  "L-B06": { k: "Free daily trial", h: ["No sign-up.", "No wallet."], stats: [["30", "chats a day"], ["5", "images or clips"]] },
  "L-B07": { k: "For developers", h: ["Keep your SDK.", "Swap the URL."], code: ["base_url = \"https://runhollow.xyz/v1\"", "# OpenAI and Anthropic formats"] },
  "L-B08": { k: "Receipts", h: ["Every call", "gets a receipt."], code: ["model    gemini-3.5-flash", "tokens   in / out", "cost     written when the call ends"] },
  "L-B09": { k: "Stay safe", h: ["One CA.", "One source."], sub: "The real CA goes up on runhollow.xyz and @runhollow_ai only. Nobody from Hollow DMs first." },
  "L-B10": { k: "Tomorrow", h: ["Hollow on", "Elysium."], sub: "runhollow.xyz" },
  "L-A01": { k: "Live on Elysium", h: ["Hollow", "is live."], ca: true },
  "L-A02": { k: "Check before you buy", h: ["Verify", "the CA."], ca: true, sub: "It has to match the one under the headline on runhollow.xyz." },
  "L-A03": { k: "Use it", h: ["Type. Enter.", "You're in."], sub: "Ask from the homepage and land in the chat. No account." },
  "L-A04": { k: "How it works", h: ["Prompt first.", "Name never."], strike: ["IP address", "API key", "Wallet"] },
  "L-A05": { k: "Hollow CLI", h: ["Ask from", "your shell."], code: ["$ hollow login", "$ hollow \"your question\""] },
  "L-A06": { k: "Said plainly", h: ["No token", "needed."], sub: "The token isn't required to use Hollow, and it doesn't make a prompt more private. The trial stays free." },
  "L-A07": { k: "runhollow.xyz/models", h: ["Chat. Image.", "Video. Music."], stats: [["23", "models"], ["10", "labs"]] },
  "L-A08": { k: "Limits", h: ["We strip", "the envelope."], sub: "If your prompt names you, the host reads it. Hollow removes everything around the prompt." },
  "L-A09": { k: "Next", h: ["Sealed tier.", "Epochs."], sub: "Beyond the test model, and receipts rolled into a checkable root. Posted when they ship." },
  "L-A10": { k: "Live on Elysium", h: ["Ask any model.", "Stay nameless."], sub: "runhollow.xyz" },
};

const GRID = "rgba(255,255,255,.07)";
const body = "var(--font-sc-body), ui-sans-serif, sans-serif";
const mono = "var(--font-geist-mono), ui-monospace, monospace";
const box = (s?: CSSProperties): CSSProperties => ({ border: "1px dashed rgba(255,255,255,.26)", ...s });

function MarkBox({ size }: { size: number }) {
  const b = Math.round(size * 0.18);
  const c = (s: CSSProperties): CSSProperties => ({ position: "absolute", width: b, height: b, borderColor: "#fff", borderStyle: "solid", borderWidth: 0, ...s });
  return (
    <div style={{ position: "relative", width: size, height: size, background: "#000", boxShadow: "0 0 0 1px rgba(255,255,255,.3)", display: "grid", placeItems: "center" }}>
      <span style={c({ top: -b / 2, left: -b / 2, borderTopWidth: 3, borderLeftWidth: 3 })} />
      <span style={c({ bottom: -b / 2, right: -b / 2, borderBottomWidth: 3, borderRightWidth: 3 })} />
      <span style={{ color: "#fff", filter: `drop-shadow(0 0 ${size / 14}px rgba(255,255,255,.8)) drop-shadow(0 0 ${size / 4}px rgba(255,255,255,.3))` }}><Mark size={Math.round(size * 0.62)} /></span>
    </div>
  );
}

function Extra({ c }: { c: Card }): ReactNode {
  if (c.strike) return <ul style={{ display: "flex", flexWrap: "wrap", gap: 14, margin: 0, padding: 0, listStyle: "none" }}>{c.strike.map((s) => <li key={s} style={box({ padding: "12px 18px", fontFamily: body, fontSize: 22, letterSpacing: ".1em", textTransform: "uppercase", color: "#9b9b9b", textDecoration: "line-through" })}>{s}</li>)}</ul>;
  if (c.stats) return <div style={{ display: "flex", gap: 18 }}>{c.stats.map(([n, l]) => <div key={l} style={box({ padding: "16px 26px", minWidth: 150 })}><b style={{ display: "block", fontFamily: "var(--font-px)", fontSize: 58, lineHeight: 1 }}>{n}</b><span style={{ fontFamily: body, fontSize: 18, letterSpacing: ".12em", textTransform: "uppercase", color: "#9b9b9b" }}>{l}</span></div>)}</div>;
  if (c.code) return <pre style={box({ margin: 0, padding: "22px 28px", background: "#0b0b0b", fontFamily: mono, fontSize: 24, lineHeight: 1.6, color: "#e6e6e6", maxWidth: 900 })}>{c.code.join("\n")}</pre>;
  return null;
}

export default function Cards() {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => setId(new URLSearchParams(location.search).get("p") ?? "L-B01"), []);
  const c = id ? CARDS[id] : null;
  if (!c) return null;
  return (
    <div style={{ position: "fixed", inset: 0, width: 1600, height: 900, overflow: "hidden", background: "#000", color: "#fff", WebkitFontSmoothing: "antialiased" }}>
      <style>{"nextjs-portal{display:none!important}"}</style>
      <div style={{ position: "absolute", inset: 0, backgroundImage: `linear-gradient(${GRID} 1px, transparent 1px), linear-gradient(90deg, ${GRID} 1px, transparent 1px)`, backgroundSize: "80px 80px" }} />
      {[[16, 1], [17, 1], [19, 9], [18, 9], [1, 9]].map(([x, y], i) => <div key={i} style={{ position: "absolute", left: x * 80, top: y * 80, width: 80, height: 80, background: "rgba(255,255,255,.05)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.2)" }} />)}
      <div style={{ position: "absolute", left: 1150, top: -150, width: 700, height: 700, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(255,255,255,.12), transparent)" }} />
      <div style={{ position: "absolute", right: 110, top: 100 }}><MarkBox size={120} /></div>
      <div style={{ position: "absolute", left: 110, top: 70, right: 110, bottom: 130, display: "flex", flexDirection: "column", justifyContent: "center", gap: 34 }}>
        <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 12, fontFamily: body, fontSize: 20, letterSpacing: ".16em", textTransform: "uppercase", color: "#a3a3a3" }}>
          <i style={{ width: 11, height: 11, background: "#fff", display: "inline-block" }} />{c.k}
        </p>
        <h1 style={{ margin: 0, fontFamily: "var(--font-px)", fontWeight: 700, fontSize: 104, lineHeight: 1.04, letterSpacing: ".01em", textTransform: "uppercase" }}>
          {c.h[0]}{c.h[1] && <><br /><span style={{ color: "#6f6f6f" }}>{c.h[1]}</span></>}
        </h1>
        {c.sub && <p style={{ margin: 0, maxWidth: 1000, fontFamily: body, fontSize: 30, lineHeight: 1.4, color: "#c4c4c4" }}>{c.sub}</p>}
        {c.ca && <div style={box({ display: "inline-flex", alignSelf: "flex-start", fontSize: 26 })}><b style={{ padding: "16px 22px", fontFamily: body, borderRight: "1px dashed rgba(255,255,255,.26)" }}>CA</b><code style={{ padding: "16px 22px", fontFamily: mono, color: "#e6e6e6" }}>{CA}</code></div>}
        <Extra c={c} />
      </div>
      <p style={{ position: "absolute", left: 110, bottom: 60, margin: 0, display: "flex", alignItems: "center", gap: 12, fontFamily: "var(--font-px)", fontSize: 26 }}><Mark size={26} /> HOLLOW</p>
      <p style={{ position: "absolute", right: 110, bottom: 62, margin: 0, fontFamily: body, fontSize: 22, color: "#9b9b9b" }}>runhollow.xyz</p>
    </div>
  );
}
