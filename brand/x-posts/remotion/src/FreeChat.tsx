// V2 · The models and the free chat. Counts and names come from /v1/models; the chat exchange is a real reply
// Nemotron 3.5 Bolt gave on getstatic.xyz's free trial.
import React from "react";
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig, spring } from "remotion";
import data from "./data.json";
import { C, MONO, Footer, Label, Mark, Stage, Typed, Words, ease, useIn, useOut } from "./theme";

const Q = "Three names for a small coffee shop by the sea. Plain text, one per line.";
const A = ["Tidal Brew", "Seaside Sip", "Ocean Bean"];

export const FreeChat: React.FC = () => (
  <Stage rail={1}>
    <Sequence durationInFrames={170}><Models /></Sequence>
    <Sequence from={160} durationInFrames={200}><Chat /></Sequence>
    <Sequence from={350}><Free /></Sequence>
  </Stage>
);

const Models: React.FC = () => {
  const f = useCurrentFrame(); const { fps } = useVideoConfig();
  const out = useOut(170, 14);
  const n = Math.round(interpolate(spring({ frame: f - 6, fps, config: { damping: 30 }, durationInFrames: 50 }), [0, 1], [0, data.chat]));
  const makers = Object.entries(data.makers as Record<string, string[]>).sort((a, b) => b[1].length - a[1].length);
  return (
    <AbsoluteFill style={{ padding: "160px 96px 120px", opacity: out }}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 40 }}>
        <span style={{ fontSize: 300, fontWeight: 300, letterSpacing: "-.06em", lineHeight: 0.8, color: C.acc, fontVariantNumeric: "tabular-nums" }}>{n}</span>
        <div style={{ fontSize: 96, fontWeight: 300, letterSpacing: "-.04em", lineHeight: 1, paddingBottom: 8 }}>
          <Words text="chat models." at={10} /><br /><Words text="One gateway." at={22} color={() => C.amb} />
        </div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${makers.length}, 1fr)`, gap: 18, marginTop: 64 }}>
        {makers.map(([mk, names], i) => {
          const s = ease(f, 40 + i * 8, 62 + i * 8);
          return (
            <div key={mk} style={{ borderTop: `2px solid ${C.acc}`, paddingTop: 16, opacity: s, transform: `translateY(${(1 - s) * 30}px)` }}>
              <Label color={C.acc}>{mk}</Label>
              <div style={{ marginTop: 12, display: "grid", gap: 6 }}>
                {names.map((nm, k) => <span key={nm} style={{ fontSize: 24, color: C.fg, opacity: ease(f, 56 + i * 8 + k * 4, 70 + i * 8 + k * 4) }}>{nm}</span>)}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 96, bottom: 70, display: "flex", gap: 34, opacity: ease(f, 100, 120) }}>
        {[["Image", data.image], ["Video", data.video], ["Music", data.music]].map(([k, v]) => <Label key={k as string} color={C.muted}><span style={{ color: C.fg, fontSize: 26 }}>+{v}</span> {k}</Label>)}
      </div>
    </AbsoluteFill>
  );
};

const Chat: React.FC = () => {
  const f = useCurrentFrame();
  const out = useOut(200, 12);
  const s = useIn(0);
  const sent = f >= 92;
  const tilt = interpolate(s, [0, 1], [8, 0]);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: out, perspective: 1800 }}>
      <div style={{ width: 1380, height: 760, background: "rgba(29,29,27,.95)", border: `1px solid ${C.line}`, boxShadow: "0 40px 120px rgba(0,0,0,.5)", transform: `rotateX(${tilt}deg) scale(${0.92 + s * 0.08})`, opacity: s, display: "grid", gridTemplateColumns: "300px 1fr" }}>
        <div style={{ borderRight: `1px solid ${C.line}`, padding: 26, display: "flex", flexDirection: "column", gap: 18 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 24 }}><Mark size={26} />Hollow <Label color={C.acc} style={{ fontSize: 12, border: `1px solid ${C.acc}`, padding: "2px 6px" }}>chat</Label></span>
          <div style={{ marginTop: "auto", border: `1px solid ${C.line}`, padding: 18 }}>
            <Label>Free trial · today</Label>
            <div style={{ fontSize: 56, fontWeight: 300, marginTop: 6 }}>{sent ? data.trialChats - 1 : data.trialChats}<span style={{ fontSize: 18, color: C.muted }}> of {data.trialChats} left</span></div>
            <div style={{ display: "flex", gap: 3, marginTop: 10 }}>{Array.from({ length: 15 }, (_, i) => <i key={i} style={{ flex: 1, height: 8, background: sent && i === 14 ? "rgba(241,241,239,.15)" : C.acc }} />)}</div>
          </div>
          <Label>Guest · no wallet</Label>
        </div>
        <div style={{ display: "flex", flexDirection: "column", padding: "26px 40px" }}>
          <div style={{ display: "flex", gap: 14 }}>
            <Label style={{ border: `1px solid ${C.line}`, padding: "8px 12px", color: C.fg }}>{data.sample.name} ▾</Label>
            <Label style={{ border: `1px solid ${C.line}`, padding: "8px 12px" }}>Privacy <span style={{ color: C.acc }}>Anonymized</span></Label>
          </div>
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 26, paddingTop: 40 }}>
            {sent && <div style={{ alignSelf: "flex-end", maxWidth: 760, padding: "16px 22px", border: `1px solid ${C.line}`, background: "#2c2c29", fontSize: 26, opacity: ease(f, 92, 100) }}>{Q}</div>}
            {f >= 112 && (
              <div style={{ opacity: ease(f, 112, 120) }}>
                <Label color={C.acc}>{data.sample.name}</Label>
                <div style={{ marginTop: 12, fontSize: 34, lineHeight: 1.45 }}>{A.map((a, i) => <div key={a}><Typed text={a} at={118 + i * 10} cps={40} caret={i === A.length - 1} /></div>)}</div>
                <div style={{ marginTop: 14, opacity: ease(f, 150, 160) }}><Label>27 in · 11 out · free trial · 0.7s</Label></div>
              </div>
            )}
          </div>
          <div style={{ border: `1px solid ${f < 92 ? C.acc : C.line}`, padding: "20px 24px", fontSize: 26, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ color: f < 92 ? C.fg : C.dim }}>{f < 92 ? <Typed text={Q} at={14} cps={44} /> : "Ask anything"}</span>
            <Label style={{ background: f < 92 && f > 80 ? C.acc : "transparent", color: f < 92 && f > 80 ? C.bg2 : C.acc, padding: "8px 14px", border: `1px solid ${C.acc}` }}>Send ↵</Label>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Free: React.FC = () => {
  const f = useCurrentFrame();
  const words = ["No wallet.", "No account.", "No card."];
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
      <div style={{ display: "flex", gap: 36, fontSize: 112, fontWeight: 300, letterSpacing: "-.04em" }}>
        {words.map((w, i) => {
          const s = ease(f, i * 8, i * 8 + 12);
          return <span key={w} style={{ opacity: s, transform: `scale(${1.3 - s * 0.3})`, color: i === 2 ? C.acc : C.fg }}>{w}</span>;
        })}
      </div>
      <div style={{ marginTop: 40, fontSize: 40, color: C.muted, opacity: ease(f, 34, 48) }}>
        {data.trialChats} chats and {data.trialMedia} images or clips a day, free during the beta.
      </div>
      <div style={{ marginTop: 40, padding: "16px 30px", background: C.acc, color: C.bg2, fontFamily: MONO, fontSize: 26, letterSpacing: ".1em", opacity: ease(f, 44, 58) }}>getstatic.xyz</div>
      <Footer at={30} right="Public beta" />
    </AbsoluteFill>
  );
};
