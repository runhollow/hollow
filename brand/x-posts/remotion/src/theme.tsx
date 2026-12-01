// Shared look for the Hollow X videos: the site's colours, Geist type, the mark, and the field background.
import React from "react";
import { AbsoluteFill, Img, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import markJson from "./mark.json";

export const C = {
  bg: "#262624", bg2: "#1d1d1b", fg: "#f1f1ef", muted: "#b7b5a9", dim: "#8f8d84",
  acc: "#d97757", vio: "#9d8cf0", amb: "#e6b562", red: "#e5534b", green: "#7bc47f", blue: "#6aa9e0",
  line: "rgba(241,241,239,.14)",
};
export const SANS = "GeistV, sans-serif";
export const MONO = "GeistMonoV, monospace";

// Fonts: load before the first frame renders.
const fonts: [string, string, string][] = [
  ["GeistV", "Geist-Light.woff2", "300"], ["GeistV", "Geist-Regular.woff2", "400"],
  ["GeistMonoV", "GeistMono-Regular.woff2", "400"], ["GeistMonoV", "GeistMono-Medium.woff2", "500"],
];
if (typeof document !== "undefined") {
  const h = delayRender("fonts");
  Promise.all(fonts.map(([fam, file, w]) => new FontFace(fam, `url(${staticFile(file)})`, { weight: w }).load().then((f) => document.fonts.add(f))))
    .then(() => continueRender(h)).catch(() => continueRender(h));
}

export const Mark: React.FC<{ size: number; color?: string; style?: React.CSSProperties }> = ({ size, color = C.acc, style }) => (
  <svg width={size} height={size} viewBox="-2 -2 68 68" fill={color} style={style}><path fillRule="evenodd" d={markJson.d} /></svg>
);

/** 0→1 spring that starts at `at` frames. */
export const useIn = (at: number, damping = 200, durationInFrames?: number) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  return spring({ frame: f - at, fps, config: { damping }, durationInFrames });
};
export const ease = (f: number, a: number, b: number, from = 0, to = 1) =>
  interpolate(f, [a, b], [from, to], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.2, 0.7, 0.2, 1) });

/** Text that rises in word by word. */
export const Words: React.FC<{ text: string; at: number; step?: number; style?: React.CSSProperties; color?: (i: number) => string | undefined }> = ({ text, at, step = 4, style, color }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  return (
    <span style={style}>
      {text.split(" ").map((w, i) => {
        const s = spring({ frame: f - at - i * step, fps, config: { damping: 18, mass: 0.7 } });
        return (
          <span key={i} style={{ display: "inline-block", overflow: "hidden", verticalAlign: "bottom", paddingBottom: "0.08em", marginRight: "0.24em" }}>
            <span style={{ display: "inline-block", transform: `translateY(${(1 - s) * 105}%)`, opacity: Math.min(1, s * 1.4), color: color?.(i) }}>{w}</span>
          </span>
        );
      })}
    </span>
  );
};

/** Characters typed out from `at`, `cps` characters per second, with a blinking caret. */
export const Typed: React.FC<{ text: string; at: number; cps?: number; caret?: boolean; style?: React.CSSProperties }> = ({ text, at, cps = 28, caret = true, style }) => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  const n = Math.max(0, Math.min(text.length, Math.floor(((f - at) / fps) * cps)));
  const done = n >= text.length;
  const on = !done || Math.floor(f / 15) % 2 === 0;
  return <span style={{ whiteSpace: "pre-wrap", ...style }}>{text.slice(0, n)}{caret && f >= at && <span style={{ display: "inline-block", width: "0.55em", height: "1em", marginLeft: 2, background: C.acc, verticalAlign: "-0.12em", opacity: on ? 1 : 0 }} />}</span>;
};

/** The field background with a slow drift, a vignette, a faint grain and the ST rail. */
export const Stage: React.FC<{ children: React.ReactNode; rail?: number; field?: number }> = ({ children, rail = -1, field = 0.5 }) => {
  const f = useCurrentFrame(); const { durationInFrames } = useVideoConfig();
  const drift = interpolate(f, [0, durationInFrames], [1.06, 1.16]);
  return (
    <AbsoluteFill style={{ background: C.bg, color: C.fg, fontFamily: SANS, overflow: "hidden" }}>
      <AbsoluteFill style={{ opacity: field }}>
        <Img src={staticFile("field-gh.png")} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `scale(${drift}) translateX(${interpolate(f, [0, durationInFrames], [0, -30])}px)` }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "radial-gradient(70% 70% at 50% 48%, rgba(38,38,36,.93) 0%, rgba(38,38,36,.7) 60%, rgba(38,38,36,.3) 100%)" }} />
      {rail >= 0 && <Rail on={rail} />}
      {children}
      <AbsoluteFill style={{ pointerEvents: "none", opacity: 0.05, backgroundImage: "repeating-linear-gradient(0deg, #fff 0 1px, transparent 1px 3px)" }} />
    </AbsoluteFill>
  );
};

export const Rail: React.FC<{ on: number }> = ({ on }) => {
  const s = useIn(0);
  return (
    <div style={{ position: "absolute", left: 96, right: 96, top: 52, display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 18, letterSpacing: ".1em", textTransform: "uppercase", color: C.muted, opacity: s,
      backgroundImage: "repeating-linear-gradient(90deg, rgba(241,241,239,.2) 0 1px, transparent 1px 6px)", backgroundSize: `${s * 100}% 6px`, backgroundRepeat: "no-repeat", backgroundPosition: "0 50%" }}>
      {["ST/00", "01. Ask", "02. Strip", "03. Seal", "04. Prove"].map((r, i) => <span key={r} style={{ background: C.bg, padding: i === 0 ? "0 14px 0 0" : i === 4 ? "0 0 0 14px" : "0 14px", color: i === on ? C.acc : undefined }}>{r}</span>)}
    </div>
  );
};

/** Brand lockup and url pinned to the bottom. */
export const Footer: React.FC<{ right?: string; at?: number }> = ({ right = "getstatic.xyz", at = 0 }) => {
  const s = useIn(at);
  return (
    <div style={{ position: "absolute", left: 96, right: 96, bottom: 48, display: "flex", justifyContent: "space-between", alignItems: "center", opacity: s, fontFamily: MONO, fontSize: 18, letterSpacing: ".12em", textTransform: "uppercase", color: C.muted }}>
      <span style={{ display: "flex", alignItems: "center", gap: 14 }}><Mark size={34} /><span style={{ fontFamily: SANS, fontSize: 30, letterSpacing: "-.02em", textTransform: "none", color: C.fg }}>Hollow</span>
        <span style={{ fontWeight: 500, fontSize: 13, padding: "3px 8px", border: "1px solid rgba(230,181,98,.5)", color: C.amb }}>BETA</span></span>
      <span>{right}</span>
    </div>
  );
};

export const Label: React.FC<{ children: React.ReactNode; color?: string; style?: React.CSSProperties }> = ({ children, color = C.dim, style }) =>
  <span style={{ fontFamily: MONO, fontSize: 17, letterSpacing: ".12em", textTransform: "uppercase", color, ...style }}>{children}</span>;

/** Fades a scene out over its last `n` frames. */
export const useOut = (end: number, n = 12) => { const f = useCurrentFrame(); return ease(f, end - n, end, 1, 0); };
