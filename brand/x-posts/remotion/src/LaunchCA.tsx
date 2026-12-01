// V3 · Launch. The mark, "Hollow is live.", what's in it, then the CA. Pass the address as the `ca` prop;
// without one the box says the CA comes at launch.
import React from "react";
import { AbsoluteFill, Img, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig, spring } from "remotion";
import data from "./data.json";
import { C, MONO, Footer, Label, Mark, Stage, Typed, Words, ease, useIn } from "./theme";

export type LaunchProps = { ca: string };

export const LaunchCA: React.FC<LaunchProps> = ({ ca }) => {
  const f = useCurrentFrame();
  const up = ease(f, 150, 190); // the title block moves up to make room
  return (
    <Stage rail={4} field={0.6}>
      <Burst />
      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center", transform: `translateY(${-up * 190}px)` }}>
        <Logo />
        <div style={{ fontSize: 168, fontWeight: 300, letterSpacing: "-.05em", lineHeight: 1, marginTop: 30 }}>
          <Words text="Hollow is live." at={34} step={6} />
        </div>
        <div style={{ fontSize: 62, fontWeight: 300, letterSpacing: "-.03em", marginTop: 26 }}>
          <Words text="Your question goes through. Your name doesn't." at={70} step={3} color={(i) => (i < 4 ? C.vio : C.amb)} />
        </div>
      </AbsoluteFill>
      <Sequence from={170}><Facts /></Sequence>
      <Sequence from={250}><CaBox ca={ca} /></Sequence>
      <Footer at={60} right="Public beta" />
    </Stage>
  );
};

const Logo: React.FC = () => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  const s = spring({ frame: f - 4, fps, config: { damping: 11, mass: 0.8 } });
  return (
    <div style={{ position: "relative", width: 160, height: 160, display: "grid", placeItems: "center" }}>
      {[0, 1].map((i) => {
        const r = ease(f, 8 + i * 8, 50 + i * 8);
        return <div key={i} style={{ position: "absolute", width: 160 + r * 260, height: 160 + r * 260, border: `1px solid ${C.acc}`, borderRadius: "50%", opacity: (1 - r) * 0.7 }} />;
      })}
      <Mark size={140} style={{ transform: `scale(${s}) rotate(${(1 - s) * -60}deg)`, filter: `drop-shadow(0 0 ${30 + Math.sin(f / 8) * 12}px rgba(217,119,87,.6))` }} />
    </div>
  );
};

/** A quick flash of the live site behind the logo, then it settles back into the field. */
const Burst: React.FC = () => {
  const f = useCurrentFrame();
  const o = interpolate(f, [0, 6, 34], [0, 0.2, 0], { extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ opacity: o }}>
      <Img src={staticFile("site-hero.png")} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "blur(2px) saturate(.7)", transform: `scale(${1.25 - ease(f, 0, 120) * 0.15})` }} />
    </AbsoluteFill>
  );
};

const Facts: React.FC = () => {
  const items = [`${data.chat} chat models`, "image · video · music", "IP, key & wallet stripped", "free during the beta"];
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingTop: 300 }}>
      <div style={{ display: "flex", gap: 16 }}>
        {items.map((t, i) => {
          const s = ease(f, i * 7, i * 7 + 14);
          return <span key={t} style={{ fontFamily: MONO, fontSize: 22, letterSpacing: ".08em", textTransform: "uppercase", padding: "12px 18px", border: `1px solid ${C.line}`, background: "rgba(29,29,27,.8)", color: C.muted, opacity: s, transform: `translateY(${(1 - s) * 20}px)` }}><span style={{ color: [C.blue, C.amb, C.red, C.green][i], marginRight: 10 }}>●</span>{t}</span>;
        })}
      </div>
    </AbsoluteFill>
  );
};

const CaBox: React.FC<LaunchProps> = ({ ca }) => {
  const f = useCurrentFrame();
  const s = useIn(0, 14);
  const text = ca || "CA drops at launch";
  const typedDone = 6 + (text.length / 34) * 30;
  const glow = f > typedDone ? 24 + Math.sin((f - typedDone) / 7) * 18 : 0;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingTop: 560 }}>
      <div style={{ display: "flex", alignItems: "stretch", border: `1px solid ${C.acc}`, background: "rgba(29,29,27,.95)", boxShadow: `0 0 ${glow}px rgba(217,119,87,.55)`, transform: `scale(${0.85 + s * 0.15})`, opacity: s }}>
        <span style={{ padding: "22px 28px", background: C.acc, color: C.bg2, fontFamily: MONO, fontWeight: 500, fontSize: 32, letterSpacing: ".14em" }}>CA</span>
        <span style={{ padding: "22px 30px", fontFamily: MONO, fontSize: text.length > 44 ? 30 : 34, color: C.fg, minWidth: 560, textAlign: "left" }}><Typed text={text} at={6} cps={34} /></span>
      </div>
      <div style={{ marginTop: 26, opacity: ease(f, typedDone + 6, typedDone + 20) }}><Label color={C.muted} style={{ fontSize: 22 }}>getstatic.xyz</Label></div>
    </AbsoluteFill>
  );
};
