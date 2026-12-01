// V1 · What leaves the gateway. A request goes in on the left, the gateway strips it, the host gets the rest.
// Every field and the host's request come from POST /v1/outgoing on getstatic.xyz (src/data.json).
import React from "react";
import { AbsoluteFill, Sequence, interpolate, useCurrentFrame } from "remotion";
import data from "./data.json";
import { C, MONO, SANS, Footer, Label, Mark, Stage, Typed, Words, ease, useIn, useOut } from "./theme";

const ROWS: { k: string; v: string; keep: boolean }[] = [
  { k: "Prompt", v: '"hi"', keep: true },
  { k: "Model", v: data.sample.id, keep: true },
  { k: "IP address", v: "203.0.113.24", keep: false },
  { k: "API key", v: "sk-live-••••••", keep: false },
  { k: "Wallet", v: "0x71c4…9a2e", keep: false },
  { k: "User field", v: "me@example.com", keep: false },
  { k: "Metadata", v: '{"device":"laptop"}', keep: false },
  { k: "Headers", v: "browser, cookies", keep: false },
];
const DROPPED = ROWS.filter((r) => !r.keep).length;

export const WhatLeaves: React.FC = () => (
  <Stage rail={2}>
    <Sequence durationInFrames={105}><Intro /></Sequence>
    <Sequence from={95} durationInFrames={345}><Pipe /></Sequence>
    <Sequence from={430}><Outro /></Sequence>
  </Stage>
);

const Intro: React.FC = () => {
  const f = useCurrentFrame();
  const out = useOut(105, 14);
  const strike = ease(f, 52, 70);
  return (
    <AbsoluteFill style={{ justifyContent: "center", padding: "0 150px", opacity: out }}>
      <Label color={C.red} style={{ marginBottom: 26 }}><Words text="▼ The problem" at={2} step={3} /></Label>
      <div style={{ fontSize: 132, fontWeight: 300, letterSpacing: "-.04em", lineHeight: 1.02 }}>
        <Words text="Every AI call you make" at={8} />
        <br />
        <span style={{ position: "relative", display: "inline-block" }}>
          <Words text="carries your name." at={20} color={(i) => (i >= 1 ? C.acc : undefined)} />
          <span style={{ position: "absolute", left: "36%", top: "56%", height: 8, width: `${strike * 62}%`, background: C.red, borderRadius: 2 }} />
        </span>
      </div>
    </AbsoluteFill>
  );
};

const Pipe: React.FC = () => {
  const f = useCurrentFrame();
  const out = useOut(345, 14);
  const cardIn = useIn(4);
  const scanX = ease(f, 70, 110, -10, 110); // the gateway's scan passes over the request
  const travel = ease(f, 170, 215); // the kept part moves to the host
  const hostIn = useIn(200);
  return (
    <AbsoluteFill style={{ padding: "150px 96px 130px", opacity: out }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 34, opacity: cardIn }}>
        <div style={{ fontSize: 72, fontWeight: 300, letterSpacing: "-.035em" }}>What the host <span style={{ color: C.acc }}>actually</span> gets.</div>
        <Label color={C.green}>● live · /v1/outgoing</Label>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 150px 1.05fr", gap: 0, flex: 1, height: 660 }}>
        {/* the request */}
        <div style={{ border: `1px solid ${C.line}`, background: "rgba(29,29,27,.88)", transform: `translateY(${(1 - cardIn) * 40}px)`, opacity: cardIn, position: "relative", overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "20px 26px", borderBottom: `1px solid ${C.line}` }}>
            <Label>What you send</Label>
            <Label color={f > 150 ? C.red : C.dim}>{f > 150 ? `${DROPPED} stopped here` : "8 fields"}</Label>
          </div>
          {ROWS.map((r, i) => {
            const rin = ease(f, 10 + i * 4, 26 + i * 4);
            const hit = !r.keep ? ease(f, 82 + i * 7, 96 + i * 7) : 0;
            const go = r.keep ? travel : 0;
            return (
              <div key={r.k} style={{ display: "grid", gridTemplateColumns: "190px 1fr 140px", padding: "15px 26px", borderTop: i ? "1px solid rgba(241,241,239,.07)" : 0, alignItems: "center", fontSize: 25,
                opacity: rin * (1 - hit * 0.55), transform: `translateX(${(1 - rin) * -30 - hit * 14}px)` }}>
                <Label style={{ fontSize: 16 }}>{r.k}</Label>
                <span style={{ fontFamily: MONO, fontSize: 22, color: C.fg, textDecoration: hit > 0.5 ? "line-through" : "none", textDecorationColor: C.red, opacity: 1 - go * 0.6 }}>{r.v}</span>
                <span style={{ textAlign: "right", fontFamily: MONO, fontSize: 15, letterSpacing: ".1em", color: r.keep ? C.green : C.red, opacity: r.keep ? ease(f, 120, 135) : hit }}>{r.keep ? "SENT →" : "DROPPED"}</span>
              </div>
            );
          })}
          <div style={{ position: "absolute", top: 0, bottom: 0, left: `${scanX}%`, width: 3, background: C.acc, boxShadow: `0 0 30px 8px rgba(217,119,87,.45)`, opacity: scanX > 0 && scanX < 100 ? 1 : 0 }} />
        </div>
        {/* the gateway */}
        <div style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
          <div style={{ position: "absolute", top: "50%", left: 0, right: 0, height: 2, background: `linear-gradient(90deg, ${C.acc} ${travel * 100}%, rgba(241,241,239,.12) ${travel * 100}%)` }} />
          <div style={{ width: 96, height: 96, display: "grid", placeItems: "center", background: C.bg, border: `1px solid ${C.acc}`, boxShadow: `0 0 ${20 + Math.sin(f / 6) * 10}px rgba(217,119,87,.4)`, zIndex: 1, transform: `scale(${0.6 + cardIn * 0.4})` }}><Mark size={54} /></div>
          <Label color={C.acc} style={{ background: C.bg, padding: "2px 8px", zIndex: 1 }}>Hollow</Label>
          <div style={{ position: "absolute", top: "50%", left: `${travel * 100}%`, transform: "translate(-50%,-50%)", padding: "6px 10px", background: C.acc, color: C.bg2, fontFamily: MONO, fontSize: 14, letterSpacing: ".1em", opacity: travel > 0.02 && travel < 0.98 ? 1 : 0, zIndex: 2 }}>PROMPT</div>
        </div>
        {/* the host */}
        <div style={{ border: `1px solid ${hostIn > 0.5 ? "rgba(217,119,87,.55)" : C.line}`, background: "rgba(29,29,27,.88)", opacity: 0.35 + hostIn * 0.65 }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "20px 26px", borderBottom: `1px solid ${C.line}` }}>
            <Label>What the model host gets</Label><Label>{data.outgoing.host}</Label>
          </div>
          <div style={{ padding: "26px 28px", fontFamily: MONO, fontSize: 23, lineHeight: 1.75, color: "#d8d6cc" }}>
            {f >= 205 && <>
              <div><span style={{ color: C.acc }}>POST</span> <Typed text={data.outgoing.path} at={205} cps={60} caret={false} /></div>
              <div><span style={{ color: C.acc }}>Authorization:</span> <Typed text={data.outgoing.auth.replace("Bearer ", "")} at={222} cps={55} caret={false} style={{ color: C.amb }} /></div>
              <div style={{ marginTop: 16, opacity: ease(f, 262, 275) }}>{"{"}</div>
              <div style={{ paddingLeft: 28, opacity: ease(f, 266, 279) }}>"model": "{data.outgoing.upstreamModel}",</div>
              <div style={{ paddingLeft: 28, opacity: ease(f, 270, 283) }}>"messages": [{"{"} "role": "user", "content": <span style={{ color: C.green }}>"hi"</span> {"}"}]</div>
              <div style={{ opacity: ease(f, 274, 287) }}>{"}"}</div>
              <div style={{ marginTop: 26, fontFamily: SANS, fontSize: 26, color: C.fg, opacity: ease(f, 292, 308) }}>No IP. No key. No wallet. <span style={{ color: C.dim }}>One shared key for everyone.</span></div>
            </>}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

const Outro: React.FC = () => {
  const f = useCurrentFrame();
  const s = useIn(4);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", textAlign: "center" }}>
      <div style={{ fontSize: 128, fontWeight: 300, letterSpacing: "-.04em", lineHeight: 1.04 }}>
        <Words text="Your question goes through." at={4} />
        <br />
        <Words text="Your name doesn't." at={22} color={(i) => (i < 2 ? C.vio : C.amb)} />
      </div>
      <div style={{ marginTop: 44, display: "flex", gap: 14, alignItems: "center", opacity: ease(f, 50, 66), transform: `translateY(${interpolate(s, [0, 1], [20, 0])}px)` }}>
        <span style={{ padding: "16px 30px", background: C.acc, color: C.bg2, fontFamily: MONO, fontSize: 24, letterSpacing: ".12em" }}>TRY THE PREVIEW</span>
        <span style={{ padding: "16px 30px", border: `1px solid ${C.line}`, fontFamily: MONO, fontSize: 24, letterSpacing: ".08em", color: C.fg }}>getstatic.xyz</span>
      </div>
      <Footer at={40} right="Public beta" />
    </AbsoluteFill>
  );
};
