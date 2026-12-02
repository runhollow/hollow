// Launch videos in the black landing's look (runhollow.xyz today): black ground, a hairline grid with lit cells,
// the mark in a bracketed box, Silkscreen pixel headlines, dashed boxes. Three posts: the CA reveal and two teasers.
import React from "react";
import { AbsoluteFill, Composition, continueRender, delayRender, interpolate, staticFile, useCurrentFrame } from "remotion";
import { Mark, clamp, ez } from "./kit";

export const CA = "0xf26ca926d5788fa064334b9262ed5b47d1b44efb";
const PX = "PX, monospace", BODY = "IN, ui-sans-serif, sans-serif", MONO = "ui-monospace, 'Cascadia Mono', Consolas, monospace";
const MUTE = "#9b9b9b", GREY = "#6f6f6f", DASH = "1px dashed rgba(255,255,255,.28)";

if (typeof document !== "undefined") {
  const h = delayRender("black fonts");
  Promise.all([
    new FontFace("PX", `url(${staticFile("Silkscreen-700.woff2")})`, { weight: "700" }).load(),
    new FontFace("IN", `url(${staticFile("Inter.woff2")})`, { weight: "100 900" }).load(),
  ]).then((fs) => { fs.forEach((f) => document.fonts.add(f)); continueRender(h); }).catch(() => continueRender(h));
}

const CELL = 96;
/** the hero grid: hairlines, a few lit cells fading in, and light running along traces into (cx, cy) */
const Ground: React.FC<{ cx?: number; cy?: number; at?: number }> = ({ cx = 960, cy = 300, at = 0 }) => {
  const f = useCurrentFrame();
  const lit = [[2, 2], [3, 2], [16, 1], [17, 8], [18, 8], [1, 8], [12, 9]];
  const traces = [
    { d: `M0 ${cy} H${cx - 120}`, len: cx - 120, t: 0 },
    { d: `M1920 ${cy + 96} H${cx + 216} V${cy}  H${cx + 120}`, len: 1920 - cx - 216 + 96 + 96, t: 40 },
  ];
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <AbsoluteFill style={{ backgroundImage: "linear-gradient(rgba(255,255,255,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.07) 1px, transparent 1px)", backgroundSize: `${CELL}px ${CELL}px`, opacity: ez(f, at, at + 20) }} />
      {lit.map(([x, y], i) => <div key={i} style={{ position: "absolute", left: x * CELL, top: y * CELL, width: CELL, height: CELL, background: "rgba(255,255,255,.05)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,.22)", opacity: ez(f, at + 10 + i * 6, at + 30 + i * 6) * (0.6 + 0.4 * Math.sin((f + i * 20) / 18)) }} />)}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {traces.map((t, i) => {
          const p = ((f - at - t.t) % 90) / 90; // a pulse every 3 s per trace
          return (
            <g key={i}>
              <path d={t.d} fill="none" stroke="rgba(255,255,255,.18)" strokeWidth={1.5} />
              {f > at + t.t && <path d={t.d} fill="none" stroke="#fff" strokeWidth={2.5} strokeDasharray={`90 ${t.len + 200}`} strokeDashoffset={90 - p * (t.len + 90)} style={{ filter: "drop-shadow(0 0 6px #fff)" }} />}
            </g>
          );
        })}
      </svg>
      <div style={{ position: "absolute", left: cx - 420, top: cy - 420, width: 840, height: 840, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(255,255,255,.13), transparent)" }} />
    </AbsoluteFill>
  );
};

/** the mark in its bracketed box; the brackets snap in from outside */
const MarkBox: React.FC<{ size: number; x: number; y: number; at?: number }> = ({ size, x, y, at = 0 }) => {
  const f = useCurrentFrame();
  const b = size * 0.18, o = interpolate(ez(f, at + 6, at + 22), [0, 1], [size * 0.5, 0]);
  const pulse = 0.75 + 0.25 * Math.sin(f / 12);
  const corner = (s: React.CSSProperties): React.CSSProperties => ({ position: "absolute", width: b, height: b, borderColor: "#fff", borderStyle: "solid", borderWidth: 0, ...s });
  return (
    <div style={{ position: "absolute", left: x - size / 2, top: y - size / 2, width: size, height: size, background: "#000", boxShadow: "0 0 0 1px rgba(255,255,255,.3)", display: "grid", placeItems: "center", opacity: ez(f, at, at + 12), transform: `scale(${interpolate(ez(f, at, at + 18), [0, 1], [0.86, 1])})` }}>
      <span style={corner({ top: -b / 2 - o, left: -b / 2 - o, borderTopWidth: 4, borderLeftWidth: 4 })} />
      <span style={corner({ bottom: -b / 2 - o, right: -b / 2 - o, borderBottomWidth: 4, borderRightWidth: 4 })} />
      <div style={{ filter: `drop-shadow(0 0 ${8 * pulse}px rgba(255,255,255,.9)) drop-shadow(0 0 ${30 * pulse}px rgba(255,255,255,.35))` }}><Mark size={size * 0.62} color="#fff" /></div>
    </div>
  );
};

/** pixel headline that types in, one letter per `cps` frames */
const PxType: React.FC<{ text: string; at: number; size?: number; color?: string; cps?: number; caret?: boolean }> = ({ text, at, size = 110, color = "#fff", cps = 2, caret }) => {
  const f = useCurrentFrame();
  const n = Math.max(0, Math.min(text.length, Math.floor((f - at) / cps)));
  const typing = n < text.length && f >= at;
  return (
    <div style={{ fontFamily: PX, fontWeight: 700, fontSize: size, lineHeight: 1.04, letterSpacing: ".01em", color, whiteSpace: "pre", textAlign: "center", minHeight: size * 1.04 }}>
      {text.slice(0, n)}<span style={{ opacity: (caret || typing) && f >= at && Math.floor(f / 8) % 2 === 0 ? 1 : 0 }}>_</span>
    </div>
  );
};

const Kicker: React.FC<{ children: React.ReactNode; at: number }> = ({ children, at }) => {
  const f = useCurrentFrame();
  return <p style={{ margin: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 14, fontFamily: BODY, fontSize: 26, letterSpacing: ".16em", textTransform: "uppercase", color: MUTE, opacity: ez(f, at, at + 14) }}><i style={{ width: 13, height: 13, background: "#fff", display: "inline-block" }} />{children}</p>;
};

const Foot: React.FC<{ at?: number }> = ({ at = 0 }) => {
  const f = useCurrentFrame();
  return (
    <div style={{ position: "absolute", left: 120, right: 120, bottom: 64, display: "flex", justifyContent: "space-between", alignItems: "center", opacity: ez(f, at, at + 20) }}>
      <span style={{ display: "flex", alignItems: "center", gap: 14, fontFamily: PX, fontWeight: 700, fontSize: 30, color: "#fff" }}><Mark size={30} color="#fff" /> HOLLOW</span>
      <span style={{ fontFamily: BODY, fontSize: 26, color: MUTE }}>runhollow.xyz</span>
    </div>
  );
};

const Center: React.FC<{ top: number; children: React.ReactNode; gap?: number }> = ({ top, children, gap = 26 }) => (
  <div style={{ position: "absolute", left: 0, right: 0, top, display: "flex", flexDirection: "column", alignItems: "center", gap }}>{children}</div>
);

// ---------- V1: the CA (12 s) ----------
export const VCA: React.FC = () => {
  const f = useCurrentFrame();
  const typed = Math.max(0, Math.min(CA.length, Math.floor((f - 150) / 1.5)));
  const copied = f >= 250;
  const press = f >= 244 && f < 252;
  return (
    <AbsoluteFill style={{ background: "#000", color: "#fff" }}>
      <Ground cy={250} />
      <MarkBox size={170} x={960} y={250} at={8} />
      <Center top={400}>
        <Kicker at={34}>Live on Elysium</Kicker>
        <PxType text="HOLLOW IS LIVE." at={44} />
        <PxType text="CHECK THE CA." at={84} color={GREY} />
      </Center>
      <div style={{ position: "absolute", left: 0, right: 0, top: 750, display: "flex", justifyContent: "center", opacity: ez(f, 136, 150), transform: `translateY(${interpolate(ez(f, 136, 156), [0, 1], [24, 0])}px)` }}>
        <div style={{ display: "flex", alignItems: "stretch", border: DASH, fontSize: 34 }}>
          <b style={{ padding: "22px 28px", fontFamily: BODY, borderRight: DASH }}>CA</b>
          <code style={{ padding: "22px 28px", fontFamily: MONO, color: "#e6e6e6", width: 920, whiteSpace: "pre" }}>{CA.slice(0, typed)}<span style={{ opacity: typed < CA.length ? 1 : 0 }}>▌</span></code>
          <span style={{ padding: "22px 28px", fontFamily: BODY, fontWeight: 700, letterSpacing: ".08em", borderLeft: DASH, background: copied ? "#fff" : press ? "rgba(255,255,255,.2)" : "transparent", color: copied ? "#000" : "#fff", minWidth: 150, textAlign: "center" }}>{copied ? "COPIED" : "COPY"}</span>
        </div>
      </div>
      <p style={{ position: "absolute", left: 0, right: 0, top: 880, margin: 0, textAlign: "center", fontFamily: BODY, fontSize: 28, color: "#c4c4c4", opacity: ez(f, 270, 290) }}>The only real one is under the headline on <span style={{ color: "#fff" }}>runhollow.xyz</span></p>
      <Foot at={20} />
      <AbsoluteFill style={{ background: "#000", opacity: interpolate(f, [345, 360], [0, 1], clamp) }} />
    </AbsoluteFill>
  );
};

// ---------- V2: teaser, "something is coming" (10 s) ----------
export const VSoon: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#000", color: "#fff" }}>
      <Ground cy={330} at={0} />
      <MarkBox size={210} x={960} y={330} at={30} />
      <Center top={520} gap={22}>
        <PxType text="ASK ANY MODEL." at={80} size={120} />
        <PxType text="STAY NAMELESS." at={118} size={120} color={GREY} />
        <div style={{ height: 18 }} />
        <Kicker at={170}>Coming to Elysium · soon</Kicker>
      </Center>
      <Foot at={180} />
      <AbsoluteFill style={{ background: "#000", opacity: interpolate(f, [0, 24], [1, 0], clamp) + interpolate(f, [285, 300], [0, 1], clamp) }} />
    </AbsoluteFill>
  );
};

// ---------- V3: teaser, what reaches the host (11 s) ----------
const FIELDS = [
  { k: "prompt", v: "\"fix my regex\"", keep: true },
  { k: "ip", v: "203.0.113.42" },
  { k: "api key", v: "sk-live-••••••••4f2a" },
  { k: "wallet", v: "0x9b…c41e" },
  { k: "headers", v: "user-agent, cookies, …" },
];
const Packet: React.FC<{ x: number; stripped: number; title: string; o: number }> = ({ x, stripped, title, o }) => (
  <div style={{ position: "absolute", left: x, top: 330, opacity: o, width: 560, border: DASH, background: "#0b0b0b" }}>
    <p style={{ margin: 0, padding: "16px 24px", borderBottom: DASH, fontFamily: BODY, fontSize: 22, letterSpacing: ".14em", textTransform: "uppercase", color: MUTE }}>{title}</p>
    {FIELDS.map((r) => {
      const gone = !r.keep ? stripped : 0;
      return (
        <div key={r.k} style={{ display: "flex", gap: 20, padding: "14px 24px", fontFamily: MONO, fontSize: 26, color: r.keep ? "#fff" : "#c4c4c4", opacity: 1 - gone * 0.75, textDecoration: gone > 0.5 ? "line-through" : "none" }}>
          <span style={{ width: 130, color: MUTE }}>{r.k}</span><span>{r.v}</span>
        </div>
      );
    })}
  </div>
);
export const VLeaves: React.FC = () => {
  const f = useCurrentFrame();
  const move = ez(f, 60, 150);               // the request travels from the left box to the gateway
  const strip = ez(f, 130, 170);             // identity fields are struck at the gateway
  const out = ez(f, 175, 235);               // only the prompt continues to the host
  return (
    <AbsoluteFill style={{ background: "#000", color: "#fff" }}>
      <Ground cy={540} cx={960} />
      <div style={{ position: "absolute", left: 0, right: 0, top: 110 }}><Kicker at={6}>What leaves your device</Kicker></div>
      <Packet x={interpolate(move, [0, 1], [110, 230])} stripped={strip} o={1 - out * 0.8} title="Your request" />
      <MarkBox size={150} x={960} y={540} at={20} />
      <p style={{ position: "absolute", left: 960 - 200, width: 400, top: 640, margin: 0, textAlign: "center", fontFamily: PX, fontWeight: 700, fontSize: 30, opacity: ez(f, 30, 46) }}>HOLLOW</p>
      {/* the host side */}
      <div style={{ position: "absolute", right: 120, top: 420, width: 520, border: DASH, opacity: ez(f, 40, 60) }}>
        <p style={{ margin: 0, padding: "16px 24px", borderBottom: DASH, fontFamily: BODY, fontSize: 22, letterSpacing: ".14em", textTransform: "uppercase", color: MUTE }}>Model host receives</p>
        <div style={{ padding: "18px 24px", fontFamily: MONO, fontSize: 26, minHeight: 70, opacity: out, transform: `translateX(${interpolate(out, [0, 1], [-80, 0])}px)` }}><span style={{ color: MUTE, marginRight: 20 }}>prompt</span>"fix my regex"</div>
      </div>
      <Center top={790} gap={10}>
        <PxType text="THE HOST GETS THE PROMPT." at={235} size={64} />
        <PxType text="NOTHING ELSE." at={272} size={64} color={GREY} />
      </Center>
      <Foot at={10} />
      <AbsoluteFill style={{ background: "#000", opacity: interpolate(f, [0, 12], [1, 0], clamp) + interpolate(f, [318, 330], [0, 1], clamp) }} />
    </AbsoluteFill>
  );
};

const size = { width: 1920, height: 1080, fps: 30 };
export const BlackPosts: React.FC = () => (
  <>
    <Composition id="k-ca" component={VCA} durationInFrames={360} {...size} />
    <Composition id="k-soon" component={VSoon} durationInFrames={300} {...size} />
    <Composition id="k-leaves" component={VLeaves} durationInFrames={330} {...size} />
  </>
);
