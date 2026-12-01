// V4 · Sealed mode (coming). Confidential AI: the prompt is encrypted in the browser to an attested enclave,
// so the gateway only ever carries ciphertext. Built in the repo, not live yet; the video says so.
import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame } from "remotion";
import { C, MONO, Footer, Label, Mark, Stage, Typed, Words, ease, useIn, useOut } from "./theme";

const PROMPT = "Help me answer my doctor's email about the test results";
const HEX = "0123456789abcdef";
// Deterministic noise so every render is identical.
const noise = (i: number, f: number) => HEX[Math.abs(Math.floor(Math.sin(i * 12.9898 + Math.floor(f / 2) * 78.233) * 43758.5453)) % 16];
const cipher = (n: number, f: number) => Array.from({ length: n }, (_, i) => noise(i, f)).join("");

export const Sealed: React.FC = () => (
  <Stage rail={3}>
    <Sequence durationInFrames={130}><Intro /></Sequence>
    <Sequence from={120} durationInFrames={360}><Flow /></Sequence>
    <Sequence from={470}><Outro /></Sequence>
  </Stage>
);

const Intro: React.FC = () => {
  const out = useOut(130, 14);
  return (
    <AbsoluteFill style={{ justifyContent: "center", padding: "0 150px", opacity: out }}>
      <Label color={C.vio} style={{ marginBottom: 26 }}><Words text="▲ Confidential AI" at={2} step={3} /></Label>
      <div style={{ fontSize: 124, fontWeight: 300, letterSpacing: "-.04em", lineHeight: 1.04 }}>
        <Words text="Private AI has a catch." at={8} />
        <br />
        <Words text="Someone still reads your prompt." at={34} color={(i) => (i >= 3 ? C.amb : undefined)} />
      </div>
    </AbsoluteFill>
  );
};

const Step: React.FC<{ n: string; text: string; at: number; done: boolean }> = ({ n, text, at, done }) => {
  const f = useCurrentFrame();
  const s = ease(f, at, at + 16);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "56px 1fr 40px", gap: 14, padding: "20px 26px", borderTop: `1px solid ${C.line}`, alignItems: "center", opacity: 0.25 + s * 0.75 }}>
      <span style={{ fontFamily: MONO, fontSize: 18, color: C.vio }}>{n}</span>
      <span style={{ fontSize: 27, lineHeight: 1.3 }}>{text}</span>
      <span style={{ fontFamily: MONO, fontSize: 24, color: C.green, opacity: done ? 1 : 0 }}>✓</span>
    </div>
  );
};

const Flow: React.FC = () => {
  const f = useCurrentFrame();
  const out = useOut(360, 14);
  const cardIn = useIn(2);
  const seal = ease(f, 120, 160); // plaintext turns into ciphertext
  const travel = ease(f, 175, 235); // the sealed packet crosses the gateway
  const open = ease(f, 240, 262); // the enclave opens it
  const back = ease(f, 285, 330); // the sealed answer comes back
  const shown = Math.round(PROMPT.length * (1 - seal));
  const text = PROMPT.slice(0, shown) + cipher(PROMPT.length - shown, f);
  return (
    <AbsoluteFill style={{ padding: "150px 96px 130px", opacity: out }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 30, opacity: cardIn }}>
        <div style={{ fontSize: 70, fontWeight: 300, letterSpacing: "-.035em" }}>Sealed mode: <span style={{ color: C.vio }}>locked before it leaves.</span></div>
        <Label color={C.amb}>◐ coming · built</Label>
      </div>

      {/* the prompt in the browser */}
      <div style={{ border: `1px solid ${seal > 0.5 ? "rgba(157,140,240,.6)" : C.line}`, background: "rgba(29,29,27,.9)", padding: "22px 28px", display: "flex", gap: 24, alignItems: "center", opacity: cardIn, transform: `translateY(${(1 - cardIn) * 30}px)` }}>
        <Label style={{ width: 170 }}>{seal > 0.5 ? "Sealed" : "Your browser"}</Label>
        <span style={{ fontFamily: MONO, fontSize: 28, color: seal > 0.5 ? C.vio : C.fg, flex: 1, whiteSpace: "nowrap", overflow: "hidden" }}>
          {f < 120 ? <Typed text={PROMPT} at={8} cps={40} /> : text}
        </span>
        <span style={{ fontSize: 40, opacity: seal }}>🔒</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.05fr", gap: 40, marginTop: 34 }}>
        {/* steps */}
        <div style={{ border: `1px solid ${C.line}`, background: "rgba(29,29,27,.88)" }}>
          <div style={{ padding: "18px 26px" }}><Label>How it works</Label></div>
          <Step n="01" at={40} done={f > 100} text="The enclave proves what code it runs." />
          <Step n="02" at={100} done={f > 165} text="Your browser checks it, then seals the prompt." />
          <Step n="03" at={240} done={f > 330} text="Only the enclave opens it and seals the answer back." />
        </div>

        {/* path: gateway → enclave */}
        <div style={{ position: "relative", border: `1px solid ${C.line}`, background: "rgba(29,29,27,.88)", padding: "26px 30px" }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><Label>Gateway</Label><Label>Enclave → model</Label></div>
          <div style={{ position: "relative", height: 150, marginTop: 20 }}>
            <div style={{ position: "absolute", top: 72, left: 60, right: 60, height: 2, background: `linear-gradient(90deg, ${C.vio} ${travel * 100}%, rgba(241,241,239,.12) ${travel * 100}%)` }} />
            <div style={{ position: "absolute", left: 0, top: 26, width: 96, height: 96, display: "grid", placeItems: "center", border: `1px solid ${C.acc}`, background: C.bg }}><Mark size={52} /></div>
            <div style={{ position: "absolute", right: 0, top: 26, width: 96, height: 96, display: "grid", placeItems: "center", border: `1px solid ${C.vio}`, background: C.bg,
              boxShadow: `0 0 ${10 + open * 40}px rgba(157,140,240,${0.2 + open * 0.4})`, fontSize: 40 }}>{open > 0.5 ? "🔓" : "🔒"}</div>
            <div style={{ position: "absolute", top: 72, left: `calc(60px + ${travel} * (100% - 120px))`, transform: "translate(-50%,-50%)", padding: "6px 12px", background: C.vio, color: C.bg2, fontFamily: MONO, fontSize: 15, letterSpacing: ".08em",
              opacity: travel > 0.02 && travel < 0.98 ? 1 : 0 }}>{cipher(10, f)}</div>
            <div style={{ position: "absolute", top: 72, left: `calc(100% - 60px - ${back} * (100% - 120px))`, transform: "translate(-50%,-50%)", padding: "6px 12px", border: `1px solid ${C.vio}`, background: C.bg2, color: C.vio, fontFamily: MONO, fontSize: 15,
              opacity: back > 0.02 && back < 0.98 ? 1 : 0 }}>sealed answer</div>
          </div>
          <div style={{ marginTop: 14, fontFamily: MONO, fontSize: 21, lineHeight: 1.7, color: "#d8d6cc", opacity: ease(f, 190, 210) }}>
            <div><span style={{ color: C.acc }}>gateway sees:</span> <span style={{ color: C.vio }}>{cipher(12, f)}… · ciphertext</span></div>
            <div style={{ opacity: ease(f, 250, 268) }}><span style={{ color: C.acc }}>gateway reads:</span> nothing</div>
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Outro: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
      <div style={{ fontSize: 132, fontWeight: 300, letterSpacing: "-.04em", lineHeight: 1.04 }}>
        <Words text="Even we won't" at={4} />
        <br />
        <Words text="see your prompt." at={16} color={() => C.vio} />
      </div>
      <div style={{ marginTop: 44, display: "flex", gap: 14, alignItems: "center", opacity: ease(f, 40, 56) }}>
        <span style={{ padding: "16px 30px", background: C.vio, color: C.bg2, fontFamily: MONO, fontSize: 24, letterSpacing: ".12em" }}>SEALED MODE · COMING</span>
        <span style={{ padding: "16px 30px", border: `1px solid ${C.line}`, fontFamily: MONO, fontSize: 24, letterSpacing: ".08em", color: C.fg }}>getstatic.xyz</span>
      </div>
      <Footer at={36} right="Built · waiting on enclave hardware" />
    </AbsoluteFill>
  );
};
