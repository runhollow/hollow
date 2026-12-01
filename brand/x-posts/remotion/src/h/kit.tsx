// The runhollow.xyz look for posts: night and paper, one orange, Space Grotesk set tight, halftone dots,
// the portal tunnel, LED dot-matrix numbers. Every scene is driven by the frame, so stills and videos share it.
import React from "react";
import { AbsoluteFill, Easing, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

export const C = { night: "#050607", ink: "#0d1012", paper: "#fafaf7", sunk: "#f2f1ec", fg: "#eef0ec", mute: "#9aa59f", muteInk: "#5b6560", orange: "#ff5a1f", line: "rgba(238,240,236,.14)", lineInk: "rgba(13,16,18,.12)" };
export const SG = "SG, ui-sans-serif, sans-serif";
export const MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";

if (typeof document !== "undefined") {
  const h = delayRender("font");
  new FontFace("SG", `url(${staticFile("SpaceGrotesk.woff2")})`, { weight: "300 700" }).load()
    .then((f) => { document.fonts.add(f); continueRender(h); }).catch(() => continueRender(h));
}

// ---------- timing ----------
export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
export const ez = (f: number, a: number, b: number, from = 0, to = 1) => interpolate(f, [a, b], [from, to], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) });
export const useSpring = (at: number, damping = 18) => { const f = useCurrentFrame(); const { fps } = useVideoConfig(); return spring({ frame: f - at, fps, config: { damping, mass: 0.8 } }); };
/** a frame that stills can pin: in a still every scene shows its finished state */
export const useF = () => { const f = useCurrentFrame(); const { durationInFrames } = useVideoConfig(); return durationInFrames === 1 ? 9999 : f; };

// ---------- the mark ----------
export const Mark: React.FC<{ size: number; color?: string; glow?: boolean }> = ({ size, color = C.fg, glow }) => (
  <div style={{ width: size, height: size, background: color, WebkitMaskImage: `url(${staticFile("hollow-mark.png")})`, maskImage: `url(${staticFile("hollow-mark.png")})`, WebkitMaskSize: "contain", maskSize: "contain", WebkitMaskRepeat: "no-repeat", maskRepeat: "no-repeat", filter: glow ? "drop-shadow(0 0 18px rgba(255,90,31,.6))" : undefined }} />
);

// ---------- backgrounds ----------
/** the portal: rings of dots flying toward you from one vanishing point, an orange core and the beam above it */
export const Tunnel: React.FC<{ cx?: number; cy?: number; speed?: number; core?: number; beam?: boolean; dim?: number; out?: boolean }> = ({ cx = 960, cy = 540, speed = 0.018, core = 1, beam = true, dim = 1, out }) => {
  const f = useF();
  const ph = ((f === 9999 ? 0 : f) * speed) % 1;
  const dots: React.ReactNode[] = [];
  for (let i = 0; i < 44; i++) {
    const k = out ? i + ph : i - ph + 1;
    const r = 5 * Math.pow(1.13, k);
    if (r > 1500) break;
    const n = Math.max(10, Math.round((2 * Math.PI * r) / Math.max(8, r * 0.105)));
    const size = Math.min(7, 0.5 + r * 0.011);
    const depth = Math.min(1, r / 300), far = Math.max(0, 1 - (r - 700) / 800);
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + i * 0.13;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.9;
      if (x < -10 || x > 1930 || y < -10 || y > 1090) continue;
      const lane = beam ? Math.max(0, 1 - Math.abs(x - cx) / 30) * (y < cy ? 1 : 0) : 0;
      const al = (0.1 + 0.7 * depth) * far * dim;
      dots.push(<circle key={`${i}-${j}`} cx={x} cy={y} r={size} fill={lane > 0.05 ? C.orange : C.fg} opacity={lane > 0.05 ? Math.min(1, al + 0.4 * lane) : al} />);
    }
  }
  return (
    <AbsoluteFill>
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        <defs>
          <radialGradient id="core"><stop offset="0" stopColor="#ffb08f" /><stop offset=".1" stopColor={C.orange} stopOpacity=".95" /><stop offset=".4" stopColor={C.orange} stopOpacity=".22" /><stop offset="1" stopColor={C.orange} stopOpacity="0" /></radialGradient>
          <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.orange} stopOpacity="0" /><stop offset="1" stopColor={C.orange} stopOpacity=".95" /></linearGradient>
        </defs>
        {dots}
        {beam && <rect x={cx - 1.5} y={0} width={3} height={cy} fill="url(#beam)" />}
        {core > 0 && <circle cx={cx} cy={cy} r={150 * core} fill="url(#core)" />}
      </svg>
    </AbsoluteFill>
  );
};

/** a flat halftone field: dots grow toward one side (the site's "edge" between dark and light) */
export const Halftone: React.FC<{ from?: "left" | "right" | "bottom"; color?: string; strength?: number; pitch?: number }> = ({ from = "right", color = C.fg, strength = 1, pitch = 26 }) => {
  const f = useF();
  const wob = f === 9999 ? 0 : f * 0.04;
  const dots: React.ReactNode[] = [];
  for (let y = pitch / 2; y < 1080; y += pitch)
    for (let x = pitch / 2; x < 1920; x += pitch) {
      const t = from === "right" ? x / 1920 : from === "left" ? 1 - x / 1920 : y / 1080;
      const v = Math.pow(Math.max(0, (t - 0.35) / 0.65), 1.6) * (0.85 + 0.15 * Math.sin(wob + x * 0.01 + y * 0.013));
      const r = pitch * 0.42 * v * strength;
      if (r > 0.4) dots.push(<circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={color} opacity={0.12 + 0.5 * v} />);
    }
  return <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>{dots}</svg>;
};

/** the halftone wipe between scenes: paper dots grow up from the bottom until the frame is paper (p 0→1) */
export const Wipe: React.FC<{ p: number; color?: string }> = ({ p, color = C.paper }) => {
  if (p <= 0) return null;
  const pitch = 30, dots: React.ReactNode[] = [];
  for (let y = pitch / 2; y < 1080 + pitch; y += pitch)
    for (let x = pitch / 2; x < 1920 + pitch; x += pitch) {
      const t = Math.min(1, Math.max(0, p * 2.2 - (1 - y / 1080) - 0.1));
      if (t > 0) dots.push(<circle key={`${x}-${y}`} cx={x} cy={y} r={t * pitch * 0.75} fill={color} />);
    }
  return <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>{dots}</svg>;
};

export const Glow: React.FC<{ x: number; y: number; r: number; o?: number }> = ({ x, y, r, o = 0.35 }) => (
  <div style={{ position: "absolute", left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: "50%", background: `radial-gradient(closest-side, rgba(255,90,31,${o}), rgba(255,90,31,${o / 4}) 60%, transparent)` }} />
);

// ---------- type ----------
/** words rise out of a blur, one after another */
export const Rise: React.FC<{ text: string; at?: number; step?: number; size?: number; color?: string; weight?: number; style?: React.CSSProperties }> = ({ text, at = 0, step = 3, size = 96, color = C.fg, weight = 500, style }) => {
  const f = useF();
  return (
    <div style={{ fontFamily: SG, fontSize: size, fontWeight: weight, letterSpacing: "-0.055em", lineHeight: 1.04, color, ...style }}>
      {text.split(" ").map((w, i) => {
        const p = ez(f, at + i * step, at + i * step + 22);
        return <span key={i} style={{ display: "inline-block", marginRight: "0.24em", opacity: p, transform: `translateY(${(1 - p) * 0.45}em)`, filter: `blur(${(1 - p) * 10}px)` }}>{w}</span>;
      })}
    </div>
  );
};

/** the site's headline: first line in paper (or ink), second line in orange or muted */
export const Head: React.FC<{ a: string; b?: string; at?: number; size?: number; dark?: boolean; bColor?: string; style?: React.CSSProperties }> = ({ a, b, at = 0, size = 104, dark = true, bColor = C.orange, style }) => (
  <div style={style}>
    <Rise text={a} at={at} size={size} color={dark ? C.fg : C.ink} />
    {b && <Rise text={b} at={at + a.split(" ").length * 3 + 4} size={size} color={bColor} />}
  </div>
);

export const Sub: React.FC<{ children: React.ReactNode; at?: number; dark?: boolean; size?: number; style?: React.CSSProperties }> = ({ children, at = 0, dark = true, size = 32, style }) => {
  const f = useF(); const p = ez(f, at, at + 24);
  return <p style={{ margin: 0, fontFamily: SG, fontSize: size, lineHeight: 1.4, letterSpacing: "-0.015em", color: dark ? C.mute : C.muteInk, opacity: p, transform: `translateY(${(1 - p) * 16}px)`, maxWidth: 980, ...style }}>{children}</p>;
};

export const Type: React.FC<{ text: string; at: number; cps?: number; caret?: boolean; style?: React.CSSProperties }> = ({ text, at, cps = 1.4, caret = true, style }) => {
  const f = useF();
  const n = Math.max(0, Math.min(text.length, Math.floor((f - at) * cps)));
  const blink = caret && (f === 9999 ? false : Math.floor(f / 15) % 2 === 0);
  return <span style={style}>{text.slice(0, n)}{caret && <span style={{ display: "inline-block", width: "0.08em", height: "1em", marginLeft: 3, verticalAlign: "-0.12em", background: C.orange, opacity: blink || n < text.length ? 1 : 0 }} />}</span>;
};

// ---------- frame ----------
/** brand corner, phase tag and the address, on every post */
export const Chrome: React.FC<{ phase: "before" | "after"; dark?: boolean; n: string }> = ({ phase, dark = true, n }) => {
  const f = useF(); const p = ez(f, 0, 20);
  const fg = dark ? C.fg : C.ink, mute = dark ? C.mute : C.muteInk;
  return (
    <AbsoluteFill style={{ opacity: p, fontFamily: SG, pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 96, top: 72, display: "flex", alignItems: "center", gap: 14, fontSize: 30, fontWeight: 500, letterSpacing: "-0.03em", color: fg }}>
        <Mark size={34} color={fg} /> Hollow
        <span style={{ marginLeft: 6, padding: "5px 14px", borderRadius: 999, fontSize: 17, letterSpacing: "0.01em", border: `1.5px solid ${C.orange}`, color: phase === "after" ? "#fff" : C.orange, background: phase === "after" ? C.orange : "transparent" }}>{phase === "after" ? "Live" : "Coming soon"}</span>
      </div>
      <div style={{ position: "absolute", right: 96, top: 80, fontSize: 18, letterSpacing: "0.14em", color: mute, fontFamily: MONO }}>{n}</div>
      <div style={{ position: "absolute", right: 96, bottom: 64, fontSize: 24, color: mute, letterSpacing: "-0.01em" }}>runhollow.xyz</div>
    </AbsoluteFill>
  );
};

/** a white card on paper, or a dark one on night */
export const Card: React.FC<{ children: React.ReactNode; dark?: boolean; style?: React.CSSProperties; at?: number }> = ({ children, dark, style, at = 0 }) => {
  const s = useSpring(at, 20);
  const f = useF(); const v = f === 9999 ? 1 : s;
  return <div style={{ borderRadius: 28, padding: 40, background: dark ? "rgba(13,16,18,.92)" : "#fff", border: `1.5px solid ${dark ? C.line : C.lineInk}`, boxShadow: dark ? "0 40px 80px -40px rgba(0,0,0,.9)" : "0 40px 80px -48px rgba(13,16,18,.35)", fontFamily: SG, color: dark ? C.fg : C.ink, opacity: v, transform: `translateY(${(1 - v) * 40}px) scale(${0.96 + 0.04 * v})`, ...style }}>{children}</div>;
};

export const Label: React.FC<{ children: React.ReactNode; dark?: boolean }> = ({ children, dark }) => (
  <div style={{ fontFamily: MONO, fontSize: 17, letterSpacing: "0.14em", textTransform: "uppercase", color: dark ? C.mute : C.muteInk, marginBottom: 18 }}>{children}</div>
);

// ---------- LED dot-matrix numbers ----------
const FONT: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"], "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"], "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"], "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"], "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"], "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"], "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
};
/** a dark device with a dot screen; the number counts up from 0 to `to` */
export const LED: React.FC<{ to: number; at?: number; label: string; suffix?: string; dot?: number }> = ({ to, at = 0, label, suffix = "", dot = 15 }) => {
  const f = useF();
  const v = Math.round(ez(f, at, at + 50) * to);
  const text = `${v}${suffix}`;
  const cols = text.length * 6 - 1;
  const scan = f === 9999 ? -1 : (f * 0.6) % 9;
  return (
    <div style={{ display: "inline-grid", gap: 18, padding: 34, borderRadius: 30, background: "#0b0e10", border: `1.5px solid ${C.line}`, boxShadow: "inset 0 0 60px rgba(255,90,31,.08), 0 50px 90px -40px rgba(0,0,0,.9)" }}>
      <svg width={cols * dot} height={7 * dot}>
        {Array.from({ length: 7 }, (_, y) => Array.from({ length: cols }, (_, x) => {
          const ch = text[Math.floor(x / 6)], col = x % 6;
          const on = col < 5 && FONT[ch]?.[y][col] === "1";
          return <circle key={`${x}-${y}`} cx={x * dot + dot / 2} cy={y * dot + dot / 2} r={dot * 0.36} fill={on ? C.orange : "#1b2023"} opacity={on ? (Math.abs(y - scan) < 1 ? 1 : 0.92) : 1} style={on ? { filter: "drop-shadow(0 0 6px rgba(255,90,31,.8))" } : undefined} />;
        }))}
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 16, letterSpacing: "0.14em", textTransform: "uppercase", color: C.mute }}><span>{label}</span><span style={{ color: C.orange }}>● live</span></div>
    </div>
  );
};

// ---------- widgets ----------
/** a terminal window; each line types after the previous one */
export const Terminal: React.FC<{ lines: { t: string; at: number; out?: boolean; dim?: boolean }[]; w?: number; style?: React.CSSProperties; title?: string }> = ({ lines, w = 1000, style, title = "terminal" }) => (
  <div style={{ width: w, borderRadius: 24, background: "#0b0e10", border: `1.5px solid ${C.line}`, boxShadow: "0 50px 100px -50px rgba(0,0,0,.95)", overflow: "hidden", ...style }}>
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 22px", borderBottom: `1px solid ${C.line}` }}>
      {["#ff5f57", "#febc2e", "#28c840"].map((c) => <i key={c} style={{ width: 13, height: 13, borderRadius: "50%", background: c, opacity: 0.85 }} />)}
      <span style={{ marginLeft: 12, fontFamily: MONO, fontSize: 16, color: C.mute }}>{title}</span>
    </div>
    <div style={{ padding: "24px 28px", display: "grid", gap: 12, fontFamily: MONO, fontSize: 27, lineHeight: 1.45 }}>
      {lines.map((l, i) => <TermLine key={i} {...l} />)}
    </div>
  </div>
);
const TermLine: React.FC<{ t: string; at: number; out?: boolean; dim?: boolean }> = ({ t, at, out, dim }) => {
  const f = useF();
  if (f < at) return null;
  if (out) { const p = ez(f, at, at + 12); return <div style={{ color: dim ? C.mute : C.fg, opacity: p, whiteSpace: "pre-wrap" }}>{t}</div>; }
  return <div style={{ color: C.fg, whiteSpace: "pre-wrap" }}><span style={{ color: C.orange }}>$ </span><Type text={t} at={at} cps={1.6} caret={f < at + t.length / 1.6 + 10} /></div>;
};

/** the homepage's chat bar: the prompt types, the send button pulses */
export const ChatBar: React.FC<{ text: string; at?: number; to?: string; w?: number }> = ({ text, at = 0, to = "Hollow chat", w = 1100 }) => {
  const f = useF();
  const done = f >= at + text.length / 1.4 + 8;
  const press = f === 9999 ? 0 : ez(f, at + text.length / 1.4 + 12, at + text.length / 1.4 + 18) - ez(f, at + text.length / 1.4 + 18, at + text.length / 1.4 + 26);
  return (
    <Card style={{ width: w, padding: "30px 34px" }} at={at - 10}>
      <div style={{ display: "flex", gap: 12, paddingBottom: 18, borderBottom: `1.5px solid ${C.lineInk}`, fontSize: 22, color: C.muteInk }}>To <b style={{ color: C.ink, fontWeight: 500 }}>{to}</b></div>
      <div style={{ minHeight: 110, padding: "24px 0", fontSize: 34, lineHeight: 1.4, letterSpacing: "-0.02em" }}><Type text={text} at={at} /></div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ padding: "8px 16px", borderRadius: 999, background: C.sunk, fontSize: 19, color: C.muteInk }}>Enter to open chat</span>
        <span style={{ display: "grid", placeItems: "center", width: 64, height: 64, borderRadius: "50%", background: C.orange, color: "#fff", fontSize: 30, transform: `scale(${1 - press * 0.12})`, boxShadow: done ? "0 0 0 10px rgba(255,90,31,.15)" : "none" }}>→</span>
      </div>
    </Card>
  );
};

/** the outgoing request: identifiers are struck and fly off, what the model needs stays */
export const Inspector: React.FC<{ kept: string[]; gone: string[]; at?: number; dark?: boolean; host?: string }> = ({ kept, gone, at = 0, dark = true, host }) => {
  const f = useF();
  const rows = [...gone.map((k, i) => ({ k, gone: true, i })), ...kept.map((k, i) => ({ k, gone: false, i }))];
  return (
    <Card dark={dark} style={{ width: 760, padding: "34px 38px" }} at={at}>
      <Label dark={dark}>Outgoing request{host ? ` · to ${host}` : ""}</Label>
      <div style={{ display: "grid", gap: 14, fontFamily: MONO, fontSize: 28 }}>
        {rows.map((r, n) => {
          const t0 = at + 30 + r.i * 14;
          const strike = r.gone ? ez(f, t0, t0 + 10) : 0;
          const fly = r.gone ? ez(f, t0 + 22, t0 + 44) : 0;
          const keep = r.gone ? 0 : ez(f, at + 30 + gone.length * 14 + 30 + r.i * 8, at + 30 + gone.length * 14 + 50 + r.i * 8);
          return (
            <div key={n} style={{ position: "relative", display: "flex", alignItems: "center", gap: 16, color: r.gone ? (dark ? C.fg : C.ink) : dark ? C.fg : C.ink, opacity: r.gone ? 1 - fly : 0.55 + 0.45 * keep, transform: `translateX(${fly * 240}px)`, filter: `blur(${fly * 6}px)` }}>
              <span style={{ width: 22, height: 22, borderRadius: 6, border: `2px solid ${r.gone ? C.orange : dark ? C.mute : C.muteInk}`, background: !r.gone && keep > 0.5 ? (dark ? C.fg : C.ink) : "transparent" }} />
              <span style={{ position: "relative" }}>{r.k}<i style={{ position: "absolute", left: 0, top: "52%", height: 3, width: `${strike * 100}%`, background: C.orange }} /></span>
              {!r.gone && <span style={{ marginLeft: "auto", fontSize: 18, letterSpacing: "0.12em", color: C.orange, opacity: keep }}>SENT</span>}
            </div>
          );
        })}
      </div>
    </Card>
  );
};

/** a receipt printing line by line */
export const Receipt: React.FC<{ rows: [string, string][]; at?: number; foot?: string }> = ({ rows, at = 0, foot }) => {
  const f = useF();
  const h = ez(f, at, at + 20 + rows.length * 10);
  return (
    <div style={{ width: 620, fontFamily: MONO, color: C.ink, clipPath: `inset(0 0 ${(1 - h) * 100}% 0)` }}>
      <div style={{ background: "#fff", borderRadius: "22px 22px 0 0", padding: "34px 38px 26px", boxShadow: "0 40px 80px -40px rgba(0,0,0,.7)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 18, letterSpacing: "0.14em", color: C.muteInk, marginBottom: 22 }}><span>RECEIPT</span><span style={{ color: C.orange }}>HOLLOW</span></div>
        {rows.map(([k, v], i) => (
          <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "13px 0", borderTop: i ? `1.5px dashed ${C.lineInk}` : "none", fontSize: 26, opacity: ez(f, at + 12 + i * 10, at + 22 + i * 10) }}>
            <span style={{ color: C.muteInk }}>{k}</span><span>{v}</span>
          </div>
        ))}
        {foot && <div style={{ marginTop: 16, fontSize: 18, color: C.muteInk, opacity: ez(f, at + 20 + rows.length * 10, at + 40 + rows.length * 10) }}>{foot}</div>}
      </div>
      <svg width={620} height={22} style={{ display: "block" }}><path d={`M0 0 ${Array.from({ length: 31 }, (_, i) => `L${i * 20 + 10} 18 L${i * 20 + 20} 0`).join(" ")} Z`} fill="#fff" /></svg>
    </div>
  );
};

/** a code block on ink, with one line lit */
export const Code: React.FC<{ lines: string[]; hot?: number[]; at?: number; w?: number; title?: string }> = ({ lines, hot = [], at = 0, w = 1000, title }) => {
  const f = useF();
  return (
    <Card dark style={{ width: w, padding: "30px 0" }} at={at}>
      {title && <div style={{ padding: "0 36px 18px", fontFamily: MONO, fontSize: 17, letterSpacing: "0.12em", color: C.mute }}>{title}</div>}
      <div style={{ fontFamily: MONO, fontSize: 26, lineHeight: 1.7 }}>
        {lines.map((l, i) => {
          const on = hot.includes(i); const p = ez(f, at + 10 + i * 4, at + 24 + i * 4);
          return <div key={i} style={{ padding: "0 36px", whiteSpace: "pre", color: on ? C.fg : C.mute, background: on ? "rgba(255,90,31,.12)" : "transparent", boxShadow: on ? `inset 4px 0 0 ${C.orange}` : "none", opacity: p }}>{l || " "}</div>;
        })}
      </div>
    </Card>
  );
};
