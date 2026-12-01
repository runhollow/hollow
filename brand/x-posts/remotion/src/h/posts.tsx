// 30 posts about how runhollow.xyz works: B01–B15 before launch, A01–A15 after. Odd-numbered B and even-numbered A are
// stills (rendered at their last frame), the rest are videos. Numbers come from data.json (runhollow.xyz, live).
import React from "react";
import { AbsoluteFill, Sequence, interpolate } from "remotion";
import data from "./data.json";
import { C, Card, ChatBar, Chrome, Code, Glow, Halftone, Head, Inspector, Label, LED, MONO, Mark, Receipt, Rise, SG, Sub, Terminal, Tunnel, Type, Wipe, clamp, ez, useF } from "./kit";

const D = data as unknown as {
  total: number; makers: Record<string, number>; kinds: Record<string, number>; trial: { chat: number; media: number };
  epoch: unknown; outgoing: { host: string; adapter: string; kept: string[]; notSent: string[]; dropped: string[]; model: string };
};
const LABS = Object.keys(D.makers).length;
const NEVER = D.outgoing.notSent.map((s) => s.replace(/`/g, "").replace(/^your /, ""));
const Night: React.FC<{ children: React.ReactNode }> = ({ children }) => <AbsoluteFill style={{ background: C.night, fontFamily: SG }}>{children}</AbsoluteFill>;
const Paper: React.FC<{ children: React.ReactNode }> = ({ children }) => <AbsoluteFill style={{ background: C.paper, fontFamily: SG }}>{children}</AbsoluteFill>;
const at = (x: number, y: number, el: React.ReactNode, style?: React.CSSProperties) => <div style={{ position: "absolute", left: x, top: y, ...style }}>{el}</div>;
const Fade: React.FC<{ from: number; to: number; children: React.ReactNode }> = ({ from, to, children }) => {
  const f = useF(); const o = f === 9999 ? 1 : interpolate(f, [from, from + 14, to - 14, to], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
};

// ============================== BEFORE LAUNCH ==============================

/** B01 still: the problem */
export const B01 = () => (
  <Night>
    <Halftone from="right" />
    {at(96, 300, <Head a="Every AI call" b="carries your name." size={120} />)}
    {at(96, 640, <Sub>Your IP, your key, your account. Today they all travel to whoever runs the model, along with the question.</Sub>)}
    <Chrome phase="before" n="B01" />
  </Night>
);

/** B02 video: what leaves your device, stripped field by field (live /v1/outgoing) */
export const B02 = () => (
  <Night>
    <Glow x={1350} y={540} r={520} o={0.18} />
    {at(96, 250, <Head a="What leaves" b="your device." size={100} />)}
    {at(96, 560, <Sub at={40} style={{ maxWidth: 640 }}>Hollow reads the request before the host does. Anything that points back to you is removed. The model gets the prompt.</Sub>)}
    {at(1000, 190, <Inspector at={20} gone={NEVER} kept={D.outgoing.kept.slice(0, 3)} host={D.outgoing.host} />)}
    <Chrome phase="before" n="B02" />
  </Night>
);

/** B03 still: the manifesto over the tunnel */
export const B03 = () => (
  <Night>
    <Tunnel cx={1380} cy={540} />
    <AbsoluteFill style={{ background: `linear-gradient(90deg, ${C.night} 0%, ${C.night} 35%, rgba(5,6,7,.6) 60%, transparent 80%)` }} />
    {at(96, 280, <Head a="Prompt first." b="Name never." size={132} />)}
    {at(96, 620, <Sub>A private gateway to AI models. Coming to runhollow.xyz.</Sub>)}
    <Chrome phase="before" n="B03" />
  </Night>
);

/** B04 video: the four steps, a rail that slides as each one lands */
const STEPS: [string, string, string][] = [["01", "Prompt", "You ask, in the chat or over the API."], ["02", "Strip", "IP, key, wallet and the user field stop at the gateway."], ["03", "Route", "One pooled key carries the call. The host sees Hollow."], ["04", "Receipt", "Model, tokens and cost, written down."]];
export const B04 = () => {
  const f = useF();
  const s = f === 9999 ? 3 : Math.min(3, Math.floor(interpolate(f, [30, 250], [0, 4], clamp)));
  return (
    <Paper>
      <Halftone from="bottom" color={C.ink} strength={0.5} />
      {at(96, 190, <Rise text="Four steps between you and the model." size={74} color={C.ink} />)}
      <div style={{ position: "absolute", left: 96, right: 96, top: 420, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 24 }}>
        {STEPS.map(([n, k, t], i) => {
          const on = i <= s; const now = i === s;
          return (
            <Card key={k} at={20 + i * 8} style={{ padding: 34, minHeight: 300, background: now ? C.ink : "#fff", color: now ? C.fg : C.ink, transition: "none" }}>
              <div style={{ fontFamily: MONO, fontSize: 18, letterSpacing: "0.14em", color: on ? C.orange : C.muteInk }}>STEP {n}</div>
              <div style={{ fontSize: 54, fontWeight: 500, letterSpacing: "-0.05em", margin: "18px 0 14px" }}>{k}</div>
              <div style={{ fontSize: 25, lineHeight: 1.4, color: now ? C.mute : C.muteInk }}>{t}</div>
            </Card>
          );
        })}
      </div>
      <div style={{ position: "absolute", left: 96, right: 96, top: 770, height: 4, borderRadius: 2, background: C.lineInk }}>
        <div style={{ height: 4, borderRadius: 2, background: C.orange, width: `${((s + 1) / 4) * 100}%` }} />
      </div>
      <Chrome phase="before" n="B04" dark={false} />
    </Paper>
  );
};

/** B05 still: the labs behind the models (live counts) */
export const B05 = () => (
  <Night>
    {at(96, 220, <Head a={`${D.total} models.`} b={`${LABS} labs. One door.`} size={110} />)}
    <div style={{ position: "absolute", left: 96, right: 96, top: 520, display: "flex", flexWrap: "wrap", gap: 20 }}>
      {Object.entries(D.makers).sort((a, b) => b[1] - a[1]).map(([m, n], i) => (
        <div key={m} style={{ display: "flex", alignItems: "center", gap: 14, padding: "20px 30px", borderRadius: 999, border: `1.5px solid ${C.line}`, background: "rgba(238,240,236,.04)", fontSize: 40, color: C.fg, letterSpacing: "-0.02em", opacity: 0.55 + 0.45 * ((i * 7) % 5) / 4 }}>
          <i style={{ width: 14, height: 14, borderRadius: "50%", background: C.orange }} />{m}<span style={{ fontSize: 20, color: C.mute, padding: "2px 10px", borderRadius: 999, border: `1px solid ${C.line}` }}>{n}</span>
        </div>
      ))}
    </div>
    <Chrome phase="before" n="B05" />
  </Night>
);

/** B06 video: the free trial is a browser puzzle, not an account */
const hex = (n: number) => { let x = (n * 2654435761) >>> 0, s = ""; for (let i = 0; i < 16; i++) { x = (x * 1103515245 + 12345) >>> 0; s += (x >>> 24 & 15).toString(16); } return s; };
export const B06 = () => {
  const f = useF();
  const solved = f === 9999 || f > 190;
  const tries = f === 9999 ? 48211 : Math.floor(interpolate(f, [30, 190], [0, 48211], clamp));
  return (
    <Night>
      <Glow x={1360} y={560} r={480} o={0.16} />
      {at(96, 240, <Head a="No account." b="A puzzle instead." size={104} />)}
      {at(96, 560, <Sub at={20} style={{ maxWidth: 680 }}>{`Your browser solves a small proof-of-work puzzle once. That starts the free trial: ${D.trial.chat} chats and ${D.trial.media} images or clips a day. No email, no wallet.`}</Sub>)}
      {at(1010, 230, (
        <Card dark style={{ width: 780, padding: 38 }} at={10}>
          <Label dark>sha256(challenge + nonce)</Label>
          <div style={{ display: "grid", gap: 10, fontFamily: MONO, fontSize: 27 }}>
            {[0, 1, 2, 3, 4].map((i) => {
              const n = tries - (4 - i) * 7;
              const h = solved && i === 4 ? "0000" + hex(n).slice(4) : hex(n + i);
              return <div key={i} style={{ display: "flex", justifyContent: "space-between", color: i === 4 ? C.fg : C.mute, opacity: 0.4 + i * 0.15 }}><span>#{Math.max(0, n).toLocaleString("en-US")}</span><span><b style={{ color: solved && i === 4 ? C.orange : "inherit", fontWeight: 400 }}>{h.slice(0, 4)}</b>{h.slice(4)}</span></div>;
            })}
          </div>
          <div style={{ marginTop: 26, display: "flex", alignItems: "center", gap: 14, fontSize: 28, color: solved ? C.orange : C.mute }}>
            <i style={{ width: 16, height: 16, borderRadius: "50%", background: solved ? C.orange : C.mute }} />{solved ? "Solved. Trial started." : "Solving in your browser…"}
          </div>
        </Card>
      ))}
      <Chrome phase="before" n="B06" />
    </Night>
  );
};

/** B07 still: the API speaks both formats */
export const B07 = () => (
  <Paper>
    {at(96, 200, <Head a="Your SDK already works." b="Change the base URL." size={86} dark={false} bColor={C.muteInk} />)}
    {at(96, 470, <Sub dark={false} style={{ maxWidth: 640 }}>/v1 speaks the OpenAI and the Anthropic request formats. Keep your code, point it at Hollow, use a Hollow key.</Sub>)}
    {at(820, 430, <Code w={1000} title="openai · python" hot={[2, 3]} lines={["from openai import OpenAI", "client = OpenAI(", '    base_url="https://runhollow.xyz/v1",', '    api_key=HOLLOW_KEY,', ")", 'client.chat.completions.create(model="gemini-3.5-flash", ...)']} />)}
    <Chrome phase="before" n="B07" dark={false} />
  </Paper>
);

/** B08 video: many callers, one pooled key, the host sees Hollow */
export const B08 = () => {
  const f = useF();
  const users = ["your chat", "your script", "your agent", "another user", "another user"];
  return (
    <Night>
      {at(96, 140, <Head a="The host sees Hollow." b="Not you." size={92} />)}
      <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
        {users.map((_, i) => {
          const y = 470 + i * 110; const p = ez(f, 40 + i * 10, 110 + i * 10);
          return <path key={i} d={`M560 ${y} C 760 ${y}, 760 690, 960 690`} stroke={C.orange} strokeOpacity={0.6} strokeWidth={3} fill="none" strokeDasharray="600" strokeDashoffset={600 * (1 - p)} />;
        })}
        <path d="M1110 690 L 1400 690" stroke={C.orange} strokeWidth={5} strokeDasharray="300" strokeDashoffset={300 * (1 - ez(f, 150, 190))} />
      </svg>
      {users.map((u, i) => at(96, 445 + i * 110, <div style={{ width: 460, padding: "12px 22px", borderRadius: 999, border: `1.5px solid ${C.line}`, fontSize: 27, color: C.fg, opacity: ez(f, 20 + i * 8, 40 + i * 8) }}>{u}</div>))}
      {at(960, 620, <div style={{ display: "grid", placeItems: "center", width: 150, height: 140, borderRadius: 30, background: C.ink, border: `1.5px solid ${C.orange}`, boxShadow: "0 0 60px rgba(255,90,31,.35)", opacity: ez(f, 100, 130) }}><Mark size={70} glow /></div>)}
      {at(1420, 600, <Card dark at={180} style={{ width: 420, padding: 30 }}><Label dark>model host</Label><div style={{ fontSize: 30, lineHeight: 1.4 }}>Caller: <b style={{ color: C.orange, fontWeight: 500 }}>Hollow</b><br />One pooled key.<br />One address.</div></Card>)}
      <Chrome phase="before" n="B08" />
    </Night>
  );
};

/** B09 still: what a receipt holds */
export const B09 = () => (
  <Night>
    <Glow x={1300} y={560} r={500} o={0.2} />
    {at(96, 250, <Head a="Every call" b="gets a receipt." size={110} />)}
    {at(96, 560, <Sub style={{ maxWidth: 700 }}>The model, the tokens in and out, and what it cost. Written down when the call ends, so the charge can be checked later.</Sub>)}
    {at(1030, 200, <Receipt rows={[["model", D.outgoing.model], ["tokens in", "1,284"], ["tokens out", "412"], ["price version", "v3"], ["cost", "$0.0021"]]} foot="sample values · shape of a real receipt" />)}
    <Chrome phase="before" n="B09" />
  </Night>
);

/** B10 video: the Sealed tier, in preview: the prompt becomes ciphertext before it leaves the browser */
const SECRET = "Summarise my medical report and flag anything urgent.";
const scramble = (s: string, p: number, seed: number) => s.split("").map((ch, i) => (ch === " " ? " " : i / s.length < p ? "0123456789abcdef"[(i * 7 + seed) % 16] : ch)).join("");
export const B10 = () => {
  const f = useF();
  const p = f === 9999 ? 1 : ez(f, 70, 170);
  return (
    <Night>
      <Tunnel cx={1520} cy={560} dim={0.5} speed={0.012} />
      {at(96, 190, <Head a="Sealed." b="Even we can't read it." size={104} />)}
      {at(96, 470, <Sub at={20} style={{ maxWidth: 760 }}>The prompt is encrypted in your browser for a hardware enclave, so the gateway only ever holds ciphertext. In preview: on launch only a test model answers on this tier.</Sub>)}
      {at(96, 700, (
        <Card dark style={{ width: 1120, padding: "30px 36px" }} at={30}>
          <Label dark>{p < 1 ? "encrypting in your browser" : "what the gateway holds"}</Label>
          <div style={{ fontFamily: MONO, fontSize: 30, color: p < 1 ? C.fg : C.orange, letterSpacing: "0.02em" }}>{scramble(SECRET, p, Math.floor((f === 9999 ? 0 : f) / 2))}</div>
        </Card>
      ))}
      <Chrome phase="before" n="B10" />
    </Night>
  );
};

/** B11 still: what Hollow can't do (the honest post) */
export const B11 = () => (
  <Paper>
    {at(96, 190, <Head a="What Hollow" b="can't do." size={110} dark={false} bColor={C.orange} />)}
    <div style={{ position: "absolute", left: 96, right: 96, top: 520, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 22 }}>
      {[["Hide what you type", "If the prompt names you, the host reads it."], ["Stop a host's logs", "On the anonymized tier the host can still log prompt text."], ["Make an answer right", "A receipt proves the charge, not the reply."]].map(([k, t], i) => (
        <Card key={k} at={i * 6} style={{ padding: 36 }}><div style={{ fontSize: 40, fontWeight: 500, letterSpacing: "-0.04em", marginBottom: 14 }}>{k}</div><div style={{ fontSize: 26, color: C.muteInk, lineHeight: 1.4 }}>{t}</div></Card>
      ))}
    </div>
    <Chrome phase="before" n="B11" dark={false} />
  </Paper>
);

/** B12 video: chat history stays in your browser */
export const B12 = () => {
  const f = useF();
  const chats = ["Trip plan for Kyoto", "Fix this regex", "Explain a Merkle root", "Cover letter draft"];
  return (
    <Paper>
      {at(96, 220, <Head a="Your history" b="stays in this browser." size={96} dark={false} bColor={C.muteInk} />)}
      {at(96, 560, <Sub dark={false} at={20} style={{ maxWidth: 640 }}>Chats are saved on your device, not on a server. The gateway keeps the receipt of each call and nothing you said.</Sub>)}
      {at(1060, 230, (
        <Card at={10} style={{ width: 720, padding: 32 }}>
          <Label>this browser · local storage</Label>
          {chats.map((c, i) => <div key={c} style={{ display: "flex", justifyContent: "space-between", padding: "18px 0", borderTop: i ? `1.5px solid ${C.lineInk}` : "none", fontSize: 30, opacity: ez(f, 30 + i * 12, 50 + i * 12), transform: `translateX(${(1 - ez(f, 30 + i * 12, 50 + i * 12)) * 30}px)` }}><span>{c}</span><span style={{ color: C.muteInk, fontSize: 22 }}>on device</span></div>)}
        </Card>
      ))}
      {at(1060, 760, <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 28, color: C.muteInk, opacity: ez(f, 110, 130) }}><span style={{ width: 40, height: 4, background: C.orange }} />server copy: <b style={{ color: C.ink, fontWeight: 500 }}>none</b></div>)}
      <Chrome phase="before" n="B12" dark={false} />
    </Paper>
  );
};

/** B13 still: coming soon */
export const B13 = () => (
  <Night>
    <Tunnel />
    <AbsoluteFill style={{ background: "linear-gradient(180deg, transparent 45%, rgba(5,6,7,.92) 66%, #050607 80%)" }} />
    {at(0, 740, <div style={{ width: 1920, textAlign: "center" }}><Rise text="Ask any model. Stay nameless." size={92} style={{ justifyContent: "center" }} /><Sub style={{ margin: "20px auto 0", textAlign: "center" }}>Soon at runhollow.xyz</Sub></div>)}
    <Chrome phase="before" n="B13" />
  </Night>
);

/** B14 video: the teaser: dive through the tunnel, the line lands, the address */
export const B14 = () => {
  const f = useF();
  return (
    <Night>
      <Tunnel speed={0.03} core={1 + ez(f, 180, 240) * 1.5} />
      <Fade from={20} to={110}><AbsoluteFill style={{ display: "grid", placeItems: "center" }}><Rise text="The model reads your prompt." size={92} at={24} /></AbsoluteFill></Fade>
      <Fade from={110} to={200}><AbsoluteFill style={{ display: "grid", placeItems: "center" }}><Rise text="It never learns who sent it." size={92} at={114} color={C.orange} /></AbsoluteFill></Fade>
      <Sequence from={200}><AbsoluteFill style={{ display: "grid", placeItems: "center", textAlign: "center" }}><div><Rise text="Hollow" size={150} at={0} /><Sub at={12} style={{ margin: "10px auto 0" }}>Coming soon · runhollow.xyz</Sub></div></AbsoluteFill></Sequence>
      <Chrome phase="before" n="B14" />
    </Night>
  );
};

/** B15 still: behind the build */
export const B15 = () => (
  <Paper>
    {at(96, 200, <Head a="Behind the build." b="Plain parts, on purpose." size={92} dark={false} bColor={C.muteInk} />)}
    <div style={{ position: "absolute", left: 96, right: 96, top: 500, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 20 }}>
      {[["Web", "Next.js app: chat, console, docs. Installs as an app."], ["Gateway", "Fastify API. OpenAI and Anthropic formats on /v1."], ["Ledger", "Postgres for balances and receipts, kept per call."], ["CLI", "A zero-dependency Node tool: hollow \"your question\"."]].map(([k, t], i) => (
        <Card key={k} at={i * 5} style={{ padding: 34 }}><Label>{k}</Label><div style={{ fontSize: 27, lineHeight: 1.45 }}>{t}</div></Card>
      ))}
    </div>
    <Chrome phase="before" n="B15" dark={false} />
  </Paper>
);

// ============================== AFTER LAUNCH ==============================

/** A01 video: launch: out of the tunnel into "Hollow is live" */
export const A01 = () => {
  const f = useF();
  return (
    <Night>
      <Tunnel out speed={0.035} core={1.2} />
      <Wipe p={f === 9999 ? 0 : ez(f, 150, 210)} color={C.night} />
      <Sequence from={0} durationInFrames={160}><AbsoluteFill style={{ display: "grid", placeItems: "center" }}><Rise text="Hollow is live." size={150} at={20} /></AbsoluteFill></Sequence>
      <Sequence from={190}><AbsoluteFill style={{ display: "grid", placeItems: "center", textAlign: "center" }}><div><Rise text="Ask any model." size={110} /><Rise text="Stay nameless." size={110} at={10} color={C.orange} /><Sub at={30} style={{ margin: "26px auto 0" }}>runhollow.xyz · free daily trial, no account</Sub></div></AbsoluteFill></Sequence>
      <Chrome phase="after" n="A01" />
    </Night>
  );
};

/** A02 still: try it, no account */
export const A02 = () => (
  <Night>
    <Halftone from="right" />
    {at(96, 260, <Head a="Open it. Ask." b="No sign-up." size={124} />)}
    {at(96, 600, <Sub>{`The free trial starts in your browser: ${D.trial.chat} chats and ${D.trial.media} images or clips a day. A wallet only for paid models and API keys.`}</Sub>)}
    <Chrome phase="after" n="A02" />
  </Night>
);

/** A03 video: the homepage chat bar: type, Enter, you're in the chat */
export const A03 = () => {
  const f = useF();
  const T = "Here are five years of revenue notes. What are they really telling us?";
  const go = f === 9999 ? 0 : ez(f, 150, 190);
  return (
    <Paper>
      {at(96, 150, <Head a="Type on the homepage." b="Land in the chat." size={84} dark={false} bColor={C.muteInk} />)}
      {at(410, 430, <div style={{ transform: `translateY(${-go * 80}px) scale(${1 - go * 0.06})`, opacity: 1 - go }}><ChatBar text={T} at={30} /></div>)}
      {at(410, 470, (
        <div style={{ opacity: go }}>
          <Card style={{ width: 1100, padding: 32 }}>
            <Label>runhollow.xyz/chat</Label>
            <div style={{ marginLeft: "auto", width: "fit-content", maxWidth: 760, padding: "18px 24px", borderRadius: 20, background: C.sunk, fontSize: 28 }}>{T}</div>
            <div style={{ marginTop: 22, fontSize: 26, color: C.muteInk }}>Already in the box. Pick a model, press send.</div>
          </Card>
        </div>
      ))}
      <Chrome phase="after" n="A03" dark={false} />
    </Paper>
  );
};

/** A04 still: the LED count of models available */
export const A04 = () => (
  <Night>
    <Glow x={1380} y={540} r={520} o={0.18} />
    {at(96, 300, <Head a="Models available" b="right now." size={104} />)}
    {at(96, 600, <Sub style={{ maxWidth: 680 }}>{`${D.kinds.chat ?? 0} chat, ${D.kinds.image ?? 0} image, ${D.kinds.video ?? 0} video and ${D.kinds.audio ?? 0} music model${(D.kinds.audio ?? 0) === 1 ? "" : "s"}, from ${LABS} labs. Counted from the live model list.`}</Sub>)}
    {at(1040, 300, <LED to={D.total} label="models available" dot={44} />)}
    <Chrome phase="after" n="A04" />
  </Night>
);

/** A05 video: download for Windows, macOS, Android */
export const A05 = () => {
  const f = useF();
  const dev: [string, number, number, number][] = [["Windows", 520, 300, 30], ["macOS", 520, 300, 60], ["Android", 220, 420, 90]];
  return (
    <Night>
      {at(96, 150, <Head a="On your dock." b="On your home screen." size={88} />)}
      <div style={{ position: "absolute", left: 96, right: 96, top: 420, display: "flex", gap: 40, alignItems: "flex-end" }}>
        {dev.map(([k, w, h, t]) => {
          const p = ez(f, t, t + 30); const icon = ez(f, t + 60, t + 80);
          return (
            <div key={k} style={{ display: "grid", gap: 20, justifyItems: "center", opacity: p, transform: `translateY(${(1 - p) * 40}px)` }}>
              <div style={{ position: "relative", width: w, height: h, borderRadius: k === "Android" ? 36 : 20, border: `2px solid ${C.line}`, background: "linear-gradient(180deg, #0f1315, #080a0b)", display: "grid", placeItems: "center" }}>
                <div style={{ display: "grid", placeItems: "center", width: 120, height: 120, borderRadius: 28, background: C.night, border: `1.5px solid ${C.orange}`, transform: `scale(${0.6 + 0.4 * icon})`, opacity: icon, boxShadow: `0 0 ${40 * icon}px rgba(255,90,31,.4)` }}><Mark size={78} glow /></div>
              </div>
              <div style={{ fontSize: 30, color: C.fg }}>{k}<span style={{ color: C.mute }}> · installed</span></div>
            </div>
          );
        })}
      </div>
      {at(96, 950, <Sub at={130} style={{ maxWidth: 1400 }}>One click from runhollow.xyz/docs. Its own icon and window, straight into the chat.</Sub>)}
      <Chrome phase="after" n="A05" />
    </Night>
  );
};

/** A06 still: the CLI install */
export const A06 = () => (
  <Night>
    {at(96, 250, <Head a="In your shell." b="Three lines." size={110} />)}
    {at(96, 560, <Sub style={{ maxWidth: 640 }}>Zero dependencies, Node 18 or later. Uses the free trial, or your key after hollow login.</Sub>)}
    {at(860, 300, <Terminal w={960} lines={[{ t: "npm i -g runhollow.xyz/hollow-ai.tgz", at: 0 }, { t: "hollow login", at: 0 }, { t: 'hollow "explain a Merkle root in two lines"', at: 0 }]} />)}
    <Chrome phase="after" n="A06" />
  </Night>
);

/** A07 video: the CLI in use: login opens the key page, a question, an answer streams */
export const A07 = () => (
  <Night>
    <Glow x={960} y={600} r={600} o={0.12} />
    {at(96, 120, <Head a="hollow login" b="opens the key page." size={80} />)}
    {at(380, 400, <Terminal w={1160} title="~ hollow" lines={[
      { t: "hollow login", at: 20 },
      { t: "Make an API key here, then paste it below:\n  https://runhollow.xyz/app/keys", at: 50, out: true },
      { t: "API key: ••••••••••••••••  Saved.", at: 95, out: true, dim: true },
      { t: 'hollow -m gemini-3.5-flash "In one sentence: what does an API gateway do?"', at: 120 },
      { t: "An API gateway acts as a single entry point for client requests, routing them to the appropriate backend microservices while managing security, traffic, and request transformations.", at: 215, out: true },
    ]} />)}
    <Chrome phase="after" n="A07" />
  </Night>
);

/** A08 still: never sent (live list) */
export const A08 = () => (
  <Paper>
    {at(96, 190, <Head a={`${NEVER.length} things`} b="never reach the host." size={104} dark={false} bColor={C.orange} />)}
    <div style={{ position: "absolute", left: 96, top: 520, display: "flex", flexWrap: "wrap", gap: 18, width: 1500 }}>
      {NEVER.map((k) => <div key={k} style={{ display: "flex", alignItems: "center", gap: 14, padding: "18px 28px", borderRadius: 999, background: "#fff", border: `1.5px solid ${C.lineInk}`, fontSize: 34, letterSpacing: "-0.02em" }}><span style={{ color: C.orange, fontSize: 30 }}>✕</span>{k}</div>)}
    </div>
    {at(96, 820, <Sub dark={false}>{`Read from runhollow.xyz's own /v1/outgoing preview: what ${D.outgoing.host} would receive.`}</Sub>)}
    <Chrome phase="after" n="A08" dark={false} />
  </Paper>
);

/** A09 video: the labs drifting past, with their live counts */
export const A09 = () => {
  const f = useF();
  const labs = Object.entries(D.makers);
  return (
    <Night>
      {at(96, 440, <Head a="Labs behind" b="the models." size={84} />)}
      {labs.map(([m, n], i) => {
        const x = 900 + ((i * 337) % 860); const speed = 0.6 + (i % 3) * 0.35;
        const y = ((1200 - (f === 9999 ? 300 : f) * speed * 2.4 + i * 260) % 1400 + 1400) % 1400 - 160;
        return at(x, y, <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 36, color: C.fg, opacity: 0.5 + ((i * 7) % 5) / 9, letterSpacing: "-0.03em", whiteSpace: "nowrap" }}><i style={{ width: 30, height: 30, borderRadius: 8, background: `radial-gradient(circle at 30% 30%, ${C.orange}, rgba(255,90,31,.3) 60%, transparent 62%), #1b1f22` }} />{m}<span style={{ fontSize: 18, color: C.mute, padding: "3px 10px", borderRadius: 999, border: `1px solid ${C.line}` }}>{n}</span></div>);
      })}
      <Chrome phase="after" n="A09" />
    </Night>
  );
};

/** A10 still: the free trial, in numbers */
export const A10 = () => (
  <Night>
    {at(96, 250, <Head a="Free, every day." b="Reset at midnight UTC." size={96} />)}
    <div style={{ position: "absolute", left: 96, top: 560, display: "flex", gap: 40 }}>
      <LED to={D.trial.chat} label="chats a day" dot={34} />
      <LED to={D.trial.media} label="images or clips" dot={34} />
    </div>
    <Chrome phase="after" n="A10" />
  </Night>
);

/** A11 video: a call, then its receipt prints */
export const A11 = () => (
  <Paper>
    {at(96, 200, <Head a="The call ends." b="The receipt prints." size={96} dark={false} bColor={C.muteInk} />)}
    {at(96, 520, <Sub dark={false} at={30} style={{ maxWidth: 640 }}>Every response carries its call id and cost in the headers, and a receipt closes every stream.</Sub>)}
    {at(1080, 170, <Receipt at={40} rows={[["model", D.outgoing.model], ["tokens in", "1,284"], ["tokens out", "412"], ["price version", "v3"], ["cost", "$0.0021"]]} foot="sample values" />)}
    <Chrome phase="after" n="A11" dark={false} />
  </Paper>
);

/** A12 still: the API quick start */
export const A12 = () => (
  <Night>
    {at(96, 200, <Head a="One key." b="One API." size={110} />)}
    {at(96, 500, <Sub style={{ maxWidth: 620 }}>Make a key at runhollow.xyz/app/keys. Same request shape as the SDKs you already use.</Sub>)}
    {at(780, 380, <Code w={1050} title="curl" hot={[0, 1]} lines={["curl https://runhollow.xyz/v1/chat/completions \\", '  -H "authorization: Bearer $HOLLOW_KEY" \\', '  -H "content-type: application/json" \\', `  -d '{"model":"gemini-3.5-flash",`, `       "messages":[{"role":"user","content":"hi"}]}'`]} />)}
    <Chrome phase="after" n="A12" />
  </Night>
);

/** A13 video: how it fits: Chat, API, Sealed, Receipts, one after another */
const FITS: [string, string][] = [["Chat", "Every model in one chat. History stays in your browser."], ["API", "OpenAI and Anthropic formats. Change the base URL."], ["Sealed", "In preview: encrypted in your browser for an enclave."], ["Receipts", "Model, tokens and cost for every call."]];
export const A13 = () => {
  const f = useF();
  const i = f === 9999 ? 0 : Math.min(3, Math.floor(interpolate(f, [20, 280], [0, 4], clamp)));
  return (
    <Night>
      <Halftone from="left" strength={0.6} />
      {at(1010, 330, <div style={{ display: "grid", gap: 26 }}>{FITS.map(([k], n) => <div key={k} style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 30, color: n === i ? C.fg : C.mute }}><i style={{ width: n === i ? 40 : 12, height: 12, borderRadius: 6, background: n === i ? C.orange : C.line }} />{k}</div>)}</div>)}
      {FITS.map(([k, t], n) => (
        <Fade key={k} from={n === 0 ? -20 : 20 + n * 65} to={n === 3 ? 400 : 20 + (n + 1) * 65}>
          {at(96, 330, <div><Rise text={k} size={150} at={n === 0 ? 0 : 20 + n * 65} /><Sub at={n === 0 ? 10 : 30 + n * 65} style={{ maxWidth: 760, marginTop: 20 }}>{t}</Sub></div>)}
        </Fade>
      ))}
      <Chrome phase="after" n="A13" />
    </Night>
  );
};

/** A14 still: what's live and what's next (honest status) */
export const A14 = () => (
  <Paper>
    {at(96, 180, <Head a="Live today." b="And what's next." size={100} dark={false} bColor={C.muteInk} />)}
    <div style={{ position: "absolute", left: 96, right: 96, top: 470, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
      <Card style={{ padding: 40 }}><Label>live</Label>{["Chat, images, clips and music", "Free daily trial, no account", "API in OpenAI and Anthropic formats", "Apps for Windows, macOS, Android", "CLI: hollow"].map((x) => <div key={x} style={{ display: "flex", gap: 14, padding: "10px 0", fontSize: 30 }}><span style={{ color: C.orange }}>●</span>{x}</div>)}</Card>
      <Card style={{ padding: 40, background: C.ink, color: C.fg }}><Label dark>next</Label>{["Sealed tier beyond the test model", "Epochs: receipts rolled into a checkable root", "Contracts on Base for deposits"].map((x) => <div key={x} style={{ display: "flex", gap: 14, padding: "10px 0", fontSize: 30 }}><span style={{ color: C.mute }}>○</span>{x}</div>)}</Card>
    </div>
    <Chrome phase="after" n="A14" dark={false} />
  </Paper>
);

/** A15 video: the outro: halftone into paper, the line, the address */
export const A15 = () => {
  const f = useF();
  return (
    <Night>
      <Tunnel speed={0.02} />
      <Wipe p={f === 9999 ? 1 : ez(f, 90, 170)} />
      <Sequence from={0} durationInFrames={110}><AbsoluteFill style={{ display: "grid", placeItems: "center" }}><Rise text="Prompt first. Name never." size={110} at={14} /></AbsoluteFill></Sequence>
      <Sequence from={170}>
        <Paper>
          <AbsoluteFill style={{ display: "grid", placeItems: "center", textAlign: "center" }}>
            <div style={{ display: "grid", justifyItems: "center", gap: 28 }}>
              <Mark size={120} color={C.ink} />
              <div><Rise text="Ask any model." size={110} color={C.ink} at={6} /><Rise text="Stay nameless." size={110} color={C.orange} at={16} /></div>
              <div style={{ fontSize: 36, color: C.muteInk }}><Type text="runhollow.xyz" at={40} /></div>
            </div>
          </AbsoluteFill>
        </Paper>
      </Sequence>
      <Chrome phase="after" n="A15" dark={f < 175} />
    </Night>
  );
};
