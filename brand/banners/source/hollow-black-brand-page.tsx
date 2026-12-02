"use client";
// Temporary: X avatar and header in the black landing's look. Screenshot, then delete this route.
import { useEffect, useState, type CSSProperties } from "react";
import { Mark } from "@/components/brand";

const GRID = "rgba(255,255,255,.07)";
/** the hero's grid with a few lit cells and one trace running into the mark */
function Grid({ cell, lit, trace }: { cell: number; lit: [number, number][]; trace: string }) {
  return (
    <>
      <div style={{ position: "absolute", inset: 0, backgroundImage: `linear-gradient(${GRID} 1px, transparent 1px), linear-gradient(90deg, ${GRID} 1px, transparent 1px)`, backgroundSize: `${cell}px ${cell}px` }} />
      {lit.map(([x, y], i) => <div key={i} style={{ position: "absolute", left: x * cell, top: y * cell, width: cell, height: cell, background: "rgba(255,255,255,.05)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.22)" }} />)}
      <svg style={{ position: "absolute", inset: 0 }} width="100%" height="100%"><path d={trace} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="2" /></svg>
    </>
  );
}

function MarkBox({ size, x, y }: { size: number; x: number; y: number }) {
  const b = Math.round(size * 0.16), t = Math.max(2, Math.round(size / 38));
  const corner = (s: CSSProperties): CSSProperties => ({ position: "absolute", width: b, height: b, borderColor: "#fff", borderStyle: "solid", borderWidth: 0, ...s });
  return (
    <div style={{ position: "absolute", left: x, top: y, width: size, height: size, background: "#000", boxShadow: "0 0 0 1px rgba(255,255,255,.3)", display: "grid", placeItems: "center" }}>
      <span style={corner({ top: -b / 2, left: -b / 2, borderTopWidth: t, borderLeftWidth: t })} />
      <span style={corner({ bottom: -b / 2, right: -b / 2, borderBottomWidth: t, borderRightWidth: t })} />
      <span style={{ color: "#fff", filter: `drop-shadow(0 0 ${size / 14}px rgba(255,255,255,.8)) drop-shadow(0 0 ${size / 4}px rgba(255,255,255,.3))` }}><Mark size={Math.round(size * 0.62)} /></span>
    </div>
  );
}

export default function Brand() {
  const [k, setK] = useState<string | null>(null);
  useEffect(() => setK(new URLSearchParams(location.search).get("k") ?? "avatar"), []);
  if (!k) return null;
  const avatar = k === "avatar";
  const W = avatar ? 1000 : 1500, H = avatar ? 1000 : 500;
  const halo = (cx: number, cy: number, r: number) => <div style={{ position: "absolute", left: cx - r, top: cy - r, width: r * 2, height: r * 2, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(255,255,255,.16), rgba(255,255,255,.04) 55%, transparent)" }} />;
  return (
    <div style={{ position: "fixed", inset: 0, width: W, height: H, overflow: "hidden", background: "#000", color: "#fff", WebkitFontSmoothing: "antialiased" }}>
      <style>{"nextjs-portal{display:none!important}"}</style>
      {avatar ? (
        <>
          <Grid cell={100} lit={[[1, 2], [2, 2], [7, 6], [8, 6], [8, 7], [1, 7]]} trace="M200 300 H300 V500 M800 700 V600 H700" />
          {halo(500, 500, 420)}
          <MarkBox size={520} x={240} y={240} />
        </>
      ) : (
        <>
          <Grid cell={50} lit={[[22, 1], [23, 1], [25, 1], [27, 7], [28, 7], [28, 8], [19, 8]]} trace="M1150 75 H1200 V150 M1400 375 V425 H1450" />
          {halo(1260, 250, 260)}
          <MarkBox size={190} x={1165} y={155} />
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg, #000 0%, #000 42%, rgba(0,0,0,.6) 62%, transparent 78%)" }} />
          <div style={{ position: "absolute", left: 110, top: 92, display: "grid", gap: 26 }}>
            <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 10, fontFamily: "var(--font-sc-body)", fontSize: 15, letterSpacing: ".14em", color: "#a3a3a3" }}>
              <i style={{ width: 9, height: 9, background: "#fff", display: "inline-block" }} />PUBLIC BETA · PRIVATE GATEWAY TO AI MODELS
            </p>
            <h1 style={{ margin: 0, fontFamily: "var(--font-px)", fontWeight: 700, fontSize: 70, lineHeight: 1.05, letterSpacing: ".01em" }}>ASK ANY MODEL.<br /><span style={{ color: "#6f6f6f" }}>STAY NAMELESS.</span></h1>
            <p style={{ margin: 0, fontFamily: "var(--font-sc-body)", fontSize: 19, color: "#9b9b9b" }}>Your IP, key and wallet stop at Hollow · <span style={{ color: "#fff" }}>runhollow.xyz</span></p>
          </div>
        </>
      )}
    </div>
  );
}
