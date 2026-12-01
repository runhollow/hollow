"use client";
// Account avatar and X header in the homepage's look: night ground, halftone dots, the mark in paper, one orange.
// To re-render: copy to apps/web/src/app/brandtmp/page.tsx, run the web dev server, screenshot /brandtmp?k=avatar at
// 1000x1000 and /brandtmp?k=banner or ?k=plain (no logo) at 1500x500 (scale 2 for @2x) with headless Chrome, then delete the route.
import { Space_Grotesk } from "next/font/google";
import { useEffect, useRef, useState } from "react";
import { Mark } from "@/components/brand";

const g = Space_Grotesk({ subsets: ["latin"], weight: ["400", "500"] });
const NIGHT = "#050607", PAPER = "#eef0ec", ORANGE = "#ff5a1f", MUTE = "#9aa59f";

/** halftone dots: size follows a falloff around (cx, cy), from a ring radius outward (the portal's tunnel) */
function field(cv: HTMLCanvasElement, cx: number, cy: number, ring: number, reach: number, pitch: number) {
  const w = cv.width, h = cv.height, c = cv.getContext("2d")!;
  c.fillStyle = NIGHT; c.fillRect(0, 0, w, h);
  for (let y = pitch / 2; y < h; y += pitch)
    for (let x = pitch / 2; x < w; x += pitch) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < ring) continue;
      const t = Math.max(0, 1 - (d - ring) / reach);           // 1 at the ring, 0 at the reach
      const r = pitch * 0.36 * Math.pow(t, 1.3);
      if (r < 0.35) continue;
      const beam = Math.max(0, 1 - Math.abs(x - cx) / (pitch * 2.2)) * (y < cy ? 1 : 0); // the orange light on the vertical
      c.fillStyle = beam > 0.05 ? `rgba(255,90,31,${0.35 + 0.6 * beam})` : `rgba(238,240,236,${0.08 + (cv.width === cv.height ? 0.38 : 0.55) * t})`;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
  // the beam itself, coming down into the mark
  const grad = c.createLinearGradient(0, 0, 0, cy);
  grad.addColorStop(0, "rgba(255,90,31,0)"); grad.addColorStop(1, "rgba(255,90,31,.9)");
  c.fillStyle = grad; c.fillRect(cx - pitch * 0.12, 0, pitch * 0.24, cy - ring * 0.84);
}

/** the hero's portal without the mark: rings of dots shrinking into one vanishing point, an orange core and beam */
function tunnel(cv: HTMLCanvasElement, cx: number, cy: number) {
  const w = cv.width, h = cv.height, c = cv.getContext("2d")!;
  c.fillStyle = NIGHT; c.fillRect(0, 0, w, h);
  for (let i = 0, r = 6; r < 900; i++, r *= 1.105) {
    const n = Math.max(10, Math.round((2 * Math.PI * r) / Math.max(7, r * 0.11)));
    const size = Math.min(5.2, 0.6 + r * 0.012);
    const depth = Math.min(1, r / 260);                         // near the point: faint and small; outward: brighter
    const far = Math.max(0, 1 - (r - 420) / 480);               // and fading again toward the edges
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + i * 0.13;              // a slight twist from ring to ring
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.92;
      if (x < 0 || x > w || y < 0 || y > h) continue;
      const up = Math.max(0, 1 - Math.abs(x - cx) / 26) * (y < cy ? 1 : 0); // the beam's lane above the point
      const alpha = (0.12 + 0.7 * depth) * far;
      c.fillStyle = up > 0.05 ? `rgba(255,90,31,${Math.min(1, alpha + 0.35 * up)})` : `rgba(238,240,236,${alpha})`;
      c.beginPath(); c.arc(x, y, size, 0, Math.PI * 2); c.fill();
    }
  }
  const beam = c.createLinearGradient(0, 0, 0, cy);
  beam.addColorStop(0, "rgba(255,90,31,0)"); beam.addColorStop(1, "rgba(255,90,31,.95)");
  c.fillStyle = beam; c.fillRect(cx - 1.5, 0, 3, cy);
  const core = c.createRadialGradient(cx, cy, 0, cx, cy, 120);
  core.addColorStop(0, "rgba(255,170,130,1)"); core.addColorStop(0.08, "rgba(255,90,31,.95)"); core.addColorStop(0.35, "rgba(255,90,31,.25)"); core.addColorStop(1, "rgba(255,90,31,0)");
  c.fillStyle = core; c.beginPath(); c.arc(cx, cy, 120, 0, Math.PI * 2); c.fill();
}

export default function Brand() {
  const [k, setK] = useState<string | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => setK(new URLSearchParams(location.search).get("k") ?? "avatar"), []);
  useEffect(() => {
    if (!cv.current || !k) return;
    if (k === "avatar") field(cv.current, 500, 500, 340, 300, 24);
    else if (k === "plain") tunnel(cv.current, 1140, 250);
    else field(cv.current, 1170, 250, 150, 560, 18);
  }, [k]);
  if (!k) return null;
  const avatar = k === "avatar";
  const W = avatar ? 1000 : 1500, H = avatar ? 1000 : 500;
  return (
    <div className={g.className} style={{ position: "fixed", inset: 0, width: W, height: H, overflow: "hidden", background: NIGHT, color: PAPER, WebkitFontSmoothing: "antialiased" }}>
      <style>{"nextjs-portal{display:none!important}"}</style>
      <canvas ref={cv} width={W} height={H} style={{ position: "absolute", inset: 0 }} />
      {k === "plain" ? (
        <>
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(90deg, ${NIGHT} 0%, ${NIGHT} 36%, rgba(5,6,7,.75) 55%, transparent 72%)` }} />
          <div style={{ position: "absolute", left: 120, top: 100, display: "grid", gap: 22 }}>
            <p style={{ display: "flex", alignItems: "center", gap: 12, margin: 0, fontSize: 24, fontWeight: 500, letterSpacing: "-0.03em" }}>
              Hollow
              <span style={{ padding: "3px 10px", border: `1px solid ${ORANGE}`, borderRadius: 999, color: ORANGE, fontSize: 13, letterSpacing: "0.02em" }}>Beta</span>
            </p>
            <h1 style={{ margin: 0, fontSize: 80, fontWeight: 500, lineHeight: 1.02, letterSpacing: "-0.055em" }}>Ask any model.<br /><span style={{ color: ORANGE }}>Stay nameless.</span></h1>
            <p style={{ margin: 0, fontSize: 21, color: MUTE, letterSpacing: "-0.01em" }}>Your IP, key and wallet stop at the gateway · <span style={{ color: PAPER }}>runhollow.xyz</span></p>
          </div>
        </>
      ) : avatar ? (
        <>
          <div style={{ position: "absolute", left: 500 - 330, top: 500 - 330, width: 660, height: 660, borderRadius: "50%", background: `radial-gradient(closest-side, rgba(255,90,31,.28), rgba(255,90,31,.08) 60%, transparent)` }} />
          <Mark size={560} className="m" />
          <style>{`.m{position:absolute;left:220px;top:220px;color:${PAPER};filter:drop-shadow(0 0 24px rgba(255,90,31,.55)) drop-shadow(0 0 2px rgba(255,255,255,.6))}`}</style>
        </>
      ) : (
        <>
          <div style={{ position: "absolute", left: 1170 - 190, top: 250 - 190, width: 380, height: 380, borderRadius: "50%", background: `radial-gradient(closest-side, rgba(255,90,31,.3), rgba(255,90,31,.08) 60%, transparent)` }} />
          <Mark size={170} className="m" />
          <style>{`.m{position:absolute;left:1085px;top:165px;color:${PAPER};filter:drop-shadow(0 0 16px rgba(255,90,31,.55))}`}</style>
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(90deg, ${NIGHT} 0%, ${NIGHT} 38%, rgba(5,6,7,.7) 58%, transparent 75%)` }} />
          <div style={{ position: "absolute", left: 120, top: 104, display: "grid", gap: 22 }}>
            <p style={{ display: "flex", alignItems: "center", gap: 12, margin: 0, fontSize: 24, fontWeight: 500, letterSpacing: "-0.03em" }}>
              <Mark size={26} /> Hollow
              <span style={{ marginLeft: 4, padding: "3px 10px", border: `1px solid ${ORANGE}`, borderRadius: 999, color: ORANGE, fontSize: 13, letterSpacing: "0.02em" }}>Beta</span>
            </p>
            <h1 style={{ margin: 0, fontSize: 76, fontWeight: 500, lineHeight: 1.02, letterSpacing: "-0.055em" }}>Ask any model.<br /><span style={{ color: ORANGE }}>Stay nameless.</span></h1>
            <p style={{ margin: 0, fontSize: 21, color: MUTE, letterSpacing: "-0.01em" }}>Private gateway to AI models · free daily trial · <span style={{ color: PAPER }}>runhollow.xyz</span></p>
          </div>
        </>
      )}
    </div>
  );
}
