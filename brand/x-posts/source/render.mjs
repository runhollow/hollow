// Renders the X post images from live getstatic.xyz data. The videos are made with Remotion in ../remotion.
//   PW_FROM=<path to a package.json that has playwright> node render.mjs [--ca 0x...] [--only name,name]
// Without --ca the launch image and video show a placeholder; re-run with the real address once it exists.
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const { chromium } = createRequire(process.env.PW_FROM)("playwright");

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const OUT = join(HERE, "..");
const BAN = join(ROOT, "brand", "banners", "source");
const FONTS = join(ROOT, "node_modules", "geist", "dist", "fonts");
const API = "https://getstatic.xyz";
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
const CA = arg("--ca") ?? "";
const ONLY = arg("--only")?.split(",");
const want = (n) => !ONLY || ONLY.includes(n);

// ---------- live data ----------
const j = async (path, init) => { const r = await fetch(API + path, init); if (!r.ok) throw new Error(`${path} ${r.status}`); return r.json(); };
const models = (await j("/v1/models")).data.filter((m) => m.hollow?.available && !m.id.startsWith("hollow-"));
const chat = models.filter((m) => m.hollow.kind === "chat");
const media = { image: models.filter((m) => m.hollow.kind === "image"), video: models.filter((m) => m.hollow.kind === "video"), audio: models.filter((m) => m.hollow.kind === "audio") };
const trial = await j("/api/trial/status");
const sample = chat.find((m) => /bolt/.test(m.id)) ?? chat[0];
const out = await j("/v1/outgoing", { method: "POST", headers: { "content-type": "application/json", origin: API },
  body: JSON.stringify({ model: sample.id, messages: [{ role: "user", content: "hi" }], user: "me@example.com", metadata: { device: "laptop" } }) });
const makers = {};
for (const m of chat) (makers[m.owned_by] ??= []).push(m.hollow.name ?? m.id);
console.log("live:", chat.length, "chat,", media.image.length, "image,", media.video.length, "video,", media.audio.length, "music; trial", trial.chat_per_day, "/day");

// ---------- shared look (same tokens as the site and the banners) ----------
const d = JSON.parse(readFileSync(join(BAN, "mark.json"), "utf8")).d;
const f = (p) => pathToFileURL(join(FONTS, p)).href;
const field = pathToFileURL(join(BAN, "field-gh.png")).href;
const mark = (s) => `<svg width="${s}" height="${s}" viewBox="-2 -2 68 68" fill="#d97757"><path fill-rule="evenodd" d="${d}"/></svg>`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const CSS = `
@font-face { font-family: G; src: url(${f("geist-sans/Geist-Light.woff2")}); font-weight: 300; }
@font-face { font-family: G; src: url(${f("geist-sans/Geist-Regular.woff2")}); font-weight: 400; }
@font-face { font-family: M; src: url(${f("geist-mono/GeistMono-Regular.woff2")}); font-weight: 400; }
@font-face { font-family: M; src: url(${f("geist-mono/GeistMono-Medium.woff2")}); font-weight: 500; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: 1600px; height: 900px; overflow: hidden; background: #262624; color: #f1f1ef; font-family: G, sans-serif; -webkit-font-smoothing: antialiased; }
.b { position: relative; width: 100%; height: 100%; isolation: isolate; padding: 100px 88px 96px; display: flex; flex-direction: column; justify-content: center; }
.b::before { content: ""; position: absolute; inset: 0; z-index: -2; background: url(${field}) center / cover; opacity: .55; }
.b::after { content: ""; position: absolute; inset: 0; z-index: -1; background: radial-gradient(70% 70% at 50% 45%, rgba(38,38,36,.95) 0%, rgba(38,38,36,.75) 60%, rgba(38,38,36,.35) 100%); }
.mono { font-family: M, monospace; font-size: 15px; letter-spacing: .1em; text-transform: uppercase; color: #b7b5a9; }
.rail { position: absolute; left: 88px; right: 88px; top: 44px; display: flex; justify-content: space-between;
  background-image: repeating-linear-gradient(90deg, rgba(241,241,239,.2) 0 1px, transparent 1px 5px); background-size: 100% 6px; background-repeat: no-repeat; background-position: 0 50%; }
.rail span { background: #262624; padding: 0 12px; } .rail span:first-child { padding-left: 0; } .rail span:last-child { padding-right: 0; } .rail .on { color: #d97757; }
.foot { position: absolute; left: 88px; right: 88px; bottom: 40px; display: flex; justify-content: space-between; align-items: center; }
.brand { display: flex; align-items: center; gap: 12px; } .brand .w { font-family: G; font-size: 26px; letter-spacing: -.02em; color: #f1f1ef; text-transform: none; }
.beta { font-family: M; font-weight: 500; font-size: 12px; letter-spacing: .12em; padding: 3px 7px; border: 1px solid rgba(230,181,98,.5); color: #e6b562; }
.h { font-size: 78px; font-weight: 300; letter-spacing: -.035em; line-height: 1.02; } .v { color: #9d8cf0; } .a { color: #e6b562; } .acc { color: #d97757; }
.sub { font-size: 26px; color: #b7b5a9; line-height: 1.4; max-width: 52ch; margin-top: 22px; }
.card { border: 1px solid rgba(241,241,239,.16); background: rgba(29,29,27,.82); }
.k { font-family: M; font-size: 14px; letter-spacing: .1em; text-transform: uppercase; color: #8f8d84; }
.dot { font-family: M; font-size: 14px; letter-spacing: .08em; text-transform: uppercase; }
.live { color: #7bc47f; } .prev { color: #e6b562; } .plan { color: #8f8d84; } .red { color: #e5534b; }
`;
const RAIL = (on) => `<div class="rail mono">${["ST/00", "01. Ask", "02. Strip", "03. Seal", "04. Prove"].map((r, i) => `<span class="${i === on ? "on" : ""}">${r}</span>`).join("")}</div>`;
const FOOT = (right = "getstatic.xyz") => `<div class="foot mono"><span class="brand">${mark(30)}<span class="w">Hollow</span><span class="beta">Beta</span></span><span>${right}</span></div>`;
const page = (body, on = 0, right) => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div class="b">${RAIL(on)}${body}${FOOT(right)}</div></body></html>`;

// ---------- images ----------
const images = {
  "01-what-leaves": page(`
    <style>.g{display:grid;grid-template-columns:1fr 1.15fr;gap:28px;margin-top:40px}.row{display:grid;grid-template-columns:170px 1fr 120px;gap:16px;padding:13px 22px;border-top:1px solid rgba(241,241,239,.09);font-size:21px;align-items:center}
    .row:first-of-type{border-top:0}.row b{font-weight:400;font-family:M;font-size:18px;color:#f1f1ef;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.row em{font-style:normal;font-family:M;font-size:14px;letter-spacing:.1em;text-transform:uppercase;text-align:right}
    .ch{display:flex;justify-content:space-between;padding:16px 22px;border-bottom:1px solid rgba(241,241,239,.12)}pre{font-family:M;font-size:17px;line-height:1.6;color:#d8d6cc;padding:18px 22px;white-space:pre-wrap}pre i{font-style:normal;color:#d97757}</style>
    <p class="h" style="font-size:64px">What the model host <span class="acc">actually</span> gets.</p>
    <div class="g">
      <div class="card"><div class="ch"><span class="k">What you send</span><span class="k">${out.dropped_fields.length + out.not_sent.length - 1} things stop here</span></div>
        <div class="row"><span class="k">Prompt</span><b>"hi"</b><em class="live">sent</em></div>
        <div class="row"><span class="k">Model</span><b>${esc(out.model)}</b><em class="live">sent</em></div>
        ${["your IP address", "your API key or session", "your wallet address"].map((x) => `<div class="row"><span class="k">${esc(x.replace(/^your /, ""))}</span><b>yours</b><em class="red">dropped</em></div>`).join("")}
        <div class="row"><span class="k">user field</span><b>me@example.com</b><em class="red">dropped</em></div>
        <div class="row"><span class="k">metadata</span><b>{"device":"laptop"}</b><em class="red">dropped</em></div>
        <div class="row"><span class="k">headers</span><b>browser, cookies</b><em class="red">dropped</em></div>
      </div>
      <div class="card"><div class="ch"><span class="k">What the host gets</span><span class="k live">● live · /v1/outgoing</span></div>
<pre><i>${esc(out.request.method)}</i> ${esc(new URL(out.request.url).host + new URL(out.request.url).pathname)}
<i>Authorization:</i> ${esc(out.request.headers.Authorization)}
<i>User-Agent:</i> ${esc(out.request.headers["User-Agent"])}

{
  "model": "${esc(out.request.body.model)}",
  "messages": [{ "role": "user", "content": "hi" }],
  "max_tokens": ${out.request.body.max_tokens}
}</pre></div>
    </div>`, 2),

  "02-four-steps": page(`
    <style>.s{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;margin-top:54px;min-height:420px}.st{padding:26px;display:flex;flex-direction:column;gap:16px}.st h3{font-weight:300;font-size:46px;letter-spacing:-.03em}.st p{font-size:21px;line-height:1.42;color:#cfcdc3;flex:1}.n{font-family:M;font-size:15px;color:#d97757;letter-spacing:.1em}</style>
    <p class="h">Ask. Strip. Seal. Prove.</p>
    <p class="sub">Four steps between your question and the model. Here is what each one does, and where it stands in the beta.</p>
    <div class="s">
      <div class="card st"><span class="n">01</span><h3>Ask</h3><p>Pick any of ${chat.length} chat models in the browser, or call /v1 with an OpenAI or Anthropic SDK.</p><span class="dot live">● live</span></div>
      <div class="card st"><span class="n">02</span><h3>Strip</h3><p>Your IP, key, wallet, user field and headers stop at the gateway. The host sees one shared key for everyone.</p><span class="dot live">● live</span></div>
      <div class="card st"><span class="n">03</span><h3>Seal</h3><p>Encrypt the prompt in your browser to an attested enclave, so even the gateway only holds ciphertext.</p><span class="dot plan">○ built, not live yet</span></div>
      <div class="card st"><span class="n">04</span><h3>Prove</h3><p>Each charge becomes a receipt in an epoch's Merkle tree. Roots get anchored once the contracts are on Base.</p><span class="dot prev">◐ after Base deploy</span></div>
    </div>`, 1),

  "03-models": page(`
    <style>.m{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;margin-top:40px}.mk{padding:20px 22px}.mk h4{font-family:M;font-weight:500;font-size:15px;letter-spacing:.1em;text-transform:uppercase;color:#d97757;margin-bottom:10px}.mk p{font-size:20px;line-height:1.5;color:#e4e2d8}
    .md{display:flex;gap:18px;margin-top:18px}.md div{flex:1;padding:18px 22px;display:flex;justify-content:space-between;align-items:baseline;font-size:22px}.md b{font-weight:300;font-size:40px}</style>
    <p class="h" style="font-size:66px">${chat.length} chat models. <span class="a">One gateway.</span></p>
    <div class="m">${Object.entries(makers).sort((a, b) => b[1].length - a[1].length).slice(0, 6).map(([k, v]) => `<div class="card mk"><h4>${esc(k)}</h4><p>${v.slice(0, 6).map(esc).join(" · ")}</p></div>`).join("")}</div>
    <div class="md"><div class="card"><span class="k">Image</span><b>${media.image.length}</b></div><div class="card"><span class="k">Video</span><b>${media.video.length}</b></div><div class="card"><span class="k">Music</span><b>${media.audio.length}</b></div><div class="card"><span class="k">Online now</span><b class="live">${chat.length + media.image.length + media.video.length + media.audio.length}</b></div></div>`, 1),

  "04-cant-do": page(`
    <style>.c{margin-top:46px;display:grid;gap:0}.c div{display:grid;grid-template-columns:60px 1fr;gap:18px;padding:24px 0;border-top:1px solid rgba(241,241,239,.12);font-size:30px;font-weight:300;letter-spacing:-.01em;line-height:1.3}.c div span{font-family:M;font-size:16px;color:#e5534b;padding-top:9px}</style>
    <p class="mono red">▼ Read this before you trust us</p>
    <p class="h" style="margin-top:18px">What Hollow <span class="acc">can't</span> do.</p>
    <div class="c">
      <div><span>01</span>Hide what you type. If the prompt names you, the host reads it.</div>
      <div><span>02</span>Stop a host from logging prompt text on the anonymized tier.</div>
      <div><span>03</span>Remove trust in us there: the gateway reads the prompt in memory to pass it on.</div>
      <div><span>04</span>Make an answer correct. A receipt proves the charge, not the reply.</div>
    </div>`, 3),

  "05-free-beta": page(`
    <style>.t{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:56px}.t div{padding:28px;display:flex;flex-direction:column;gap:10px}.t b{font-weight:300;font-size:84px;letter-spacing:-.04em;line-height:1}.t span{font-size:22px;color:#cfcdc3}</style>
    <p class="h">Free during the beta.</p>
    <p class="sub">Every model runs on a daily free trial. No account, no wallet, no card. A short browser puzzle keeps the bots out.</p>
    <div class="t">
      <div class="card"><b>${trial.chat_per_day}</b><span>chats a day</span></div>
      <div class="card"><b>${trial.media_per_day}</b><span>images or clips a day</span></div>
      <div class="card"><b>${chat.length}</b><span>chat models to pick from</span></div>
    </div>`, 0),
};

// ---------- dev burn (read from Robinhood Chain by burns.py into burns.json) ----------
const burn = JSON.parse(readFileSync(join(HERE, "burns.json"), "utf8"));
const SUPPLY = 1_000_000_000;
const burned = burn.burns.reduce((s, r) => s + r.amount, 0);
const fmt = (n, d = 0) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const short = (a, n = 6) => `${a.slice(0, n)}…${a.slice(-4)}`;
const hhmm = (t) => new Date(t * 1000).toISOString().slice(11, 16);
images["07-dev-burn"] = page(`
  <style>.bn{display:grid;grid-template-columns:1fr 1.05fr;gap:40px;align-items:center;margin-top:10px}
  .big{font-weight:300;font-size:150px;letter-spacing:-.05em;line-height:.95}.big small{display:block;font-size:40px;letter-spacing:-.02em;color:#b7b5a9;margin-top:14px}
  .pct{display:flex;gap:16px;margin-top:34px}.pct div{padding:16px 20px}.pct b{display:block;font-weight:300;font-size:44px;letter-spacing:-.03em}
  .tl .r{display:grid;grid-template-columns:90px 1fr 170px;gap:14px;padding:17px 22px;border-top:1px solid rgba(241,241,239,.09);align-items:baseline}
  .tl .r b{font-weight:300;font-size:30px;letter-spacing:-.02em}.tl .r code{font-family:M;font-size:15px;color:#8f8d84;text-align:right}
  .tl .ch{display:flex;justify-content:space-between;padding:16px 22px;border-bottom:1px solid rgba(241,241,239,.12)}
  .flow{font-family:M;font-size:16px;color:#cfcdc3;padding:16px 22px;border-top:1px solid rgba(241,241,239,.12);display:flex;justify-content:space-between}</style>
  <p class="mono acc">▲ Dev burn · verified on Robinhood Chain</p>
  <div class="bn">
    <div>
      <p class="big">${fmt(burned)}<small>$HOLLOW burned by the dev wallet</small></p>
      <div class="pct"><div class="card"><span class="k">Of total supply</span><b class="acc">${(burned / SUPPLY * 100).toFixed(2)}%</b></div>
        <div class="card"><span class="k">Burn transactions</span><b>${burn.burns.length}</b></div>
        <div class="card"><span class="k">Dev wallet left</span><b>0</b></div></div>
    </div>
    <div class="card tl"><div class="ch"><span class="k">Every burn, ${new Date(burn.burns[0].time * 1000).toISOString().slice(0, 10)} UTC</span><span class="k live">● on-chain</span></div>
      ${burn.burns.map((r) => `<div class="r"><span class="k">${hhmm(r.time)}</span><b>${fmt(r.amount)}</b><code>tx ${short(r.tx, 8)}</code></div>`).join("")}
      <div class="flow"><span>${short(burn.burns[0].from)} → 0x…dEaD</span><span>CA ${short(burn.token)}</span></div>
    </div>
  </div>`, 4, "Chain 4663 · check it yourself");

// ---------- tech: one key for everyone ----------
images["08-one-key"] = page(`
  <style>.ok{display:grid;grid-template-columns:1fr 160px 1fr;gap:0;align-items:center;margin-top:50px}
  .us{display:grid;gap:12px}.us div{display:flex;justify-content:space-between;padding:15px 20px;font-family:M;font-size:17px;color:#cfcdc3}.us div i{font-style:normal;color:#e5534b;font-size:13px;letter-spacing:.1em}
  .gw{display:flex;flex-direction:column;align-items:center;gap:12px}.gw .bx{width:96px;height:96px;display:grid;place-items:center;border:1px solid #d97757;background:#262624;box-shadow:0 0 30px rgba(217,119,87,.4)}
  .ln{height:2px;background:linear-gradient(90deg,rgba(241,241,239,.15),#d97757)}
  .hs{padding:26px 28px}.hs pre{font-family:M;font-size:19px;line-height:1.7;color:#d8d6cc;margin-top:14px}.hs pre i{font-style:normal;color:#d97757}</style>
  <p class="h">Every user. <span class="a">One key.</span></p>
  <p class="sub">The model host can't tell one Hollow user from another. Every call reaches it on the same pooled key, from the same gateway.</p>
  <div class="ok">
    <div class="us">${[["user 1", "203.0.113.24"], ["user 2", "sk-live-••••"], ["user 3", "0x71c4…9a2e"], ["user 4", "me@example.com"]].map(([u, v]) => `<div class="card"><span>${u} · ${v}</span><i>DROPPED</i></div>`).join("")}</div>
    <div class="gw"><div class="bx">${mark(54)}</div><span class="mono acc">Hollow</span></div>
    <div class="card hs"><span class="k">What the host sees, every time</span>
<pre><i>Authorization:</i> ${esc(out.request.headers.Authorization)}
<i>User-Agent:</i> ${esc(out.request.headers["User-Agent"])}
<i>"messages":</i> [ the prompt ]</pre></div>
  </div>`, 2);

// ---------- coming: features that are built and not live yet ----------
images["09-coming-sealed"] = page(`
  <style>.cs{display:grid;grid-template-columns:1.1fr 1fr;gap:56px;align-items:center}
  .tag{display:inline-block;font-family:M;font-size:15px;letter-spacing:.14em;padding:7px 12px;border:1px solid rgba(157,140,240,.6);color:#9d8cf0;margin-bottom:26px}
  .stp{display:grid;gap:0}.stp div{display:grid;grid-template-columns:48px 1fr;gap:16px;padding:20px 24px;border-top:1px solid rgba(241,241,239,.1);font-size:23px;line-height:1.35;color:#e4e2d8}.stp div:first-child{border-top:0}.stp span{font-family:M;font-size:15px;color:#9d8cf0;padding-top:4px}
  .ct{font-family:M;font-size:16px;color:#8f8d84;word-break:break-all;padding:18px 24px;border-top:1px solid rgba(241,241,239,.12)}.ct b{color:#9d8cf0;font-weight:400}</style>
  <div class="cs">
    <div><span class="tag">COMING · SEALED MODE</span>
      <p class="h" style="font-size:84px">Even we won't <span class="v">see your prompt.</span></p>
      <p class="sub">Your browser encrypts the question to a hardware enclave before it leaves your device. The gateway only ever holds ciphertext.</p></div>
    <div class="card"><div class="stp">
      <div><span>01</span>The enclave proves what code it runs (attestation).</div>
      <div><span>02</span>Your browser checks that proof, then seals the prompt to it.</div>
      <div><span>03</span>Only the enclave opens it, asks the model, and seals the answer back.</div></div>
      <div class="ct">gateway sees: <b>9f3a1c…e07b · 2.1 KB ciphertext</b></div></div>
  </div>`, 3, "Built · waiting on enclave hardware");

images["10-coming-api"] = page(`
  <style>.ca2{display:grid;grid-template-columns:1fr 1.15fr;gap:56px;align-items:center}
  .tag{display:inline-block;font-family:M;font-size:15px;letter-spacing:.14em;padding:7px 12px;border:1px solid rgba(230,181,98,.6);color:#e6b562;margin-bottom:26px}
  pre{font-family:M;font-size:20px;line-height:1.75;color:#d8d6cc;padding:26px 28px}pre i{font-style:normal;color:#8f8d84}pre s{text-decoration:line-through;color:#e5534b}pre b{font-weight:400;color:#7bc47f}pre u{text-decoration:none;color:#d97757}</style>
  <div class="ca2">
    <div><span class="tag">COMING · HOLLOW API</span>
      <p class="h" style="font-size:80px">Change one line. <span class="a">Keep your code.</span></p>
      <p class="sub">The /v1 API speaks both OpenAI and Anthropic formats. Point your SDK at Hollow and every call loses your IP, key and identity on the way out.</p></div>
    <div class="card"><div style="display:flex;justify-content:space-between;padding:16px 28px;border-bottom:1px solid rgba(241,241,239,.12)"><span class="k">app.py</span><span class="k prev">◐ opens with deposits</span></div>
<pre><u>from</u> openai <u>import</u> OpenAI

client = OpenAI(
  <s>base_url="https://api.openai.com/v1",</s>
  <b>base_url="https://getstatic.xyz/v1",</b>
  api_key=HOLLOW_KEY,
)
<i># same calls, same streaming, ${chat.length} models</i></pre></div>
  </div>`, 1, "Built · opens with deposits");

const caText = CA || "CA drops at launch";
const LAUNCH = (anim) => `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}
  .c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:26px}
  .ca{display:flex;align-items:stretch;border:1px solid rgba(217,119,87,.6);background:rgba(29,29,27,.9);font-family:M;font-size:${CA.length > 44 ? 22 : 26}px;margin-top:18px}
  .ca span{padding:16px 20px;background:#d97757;color:#1d1d1b;letter-spacing:.12em;font-weight:500}.ca code{padding:16px 24px;color:#f1f1ef;font-family:M}
  .url{font-family:M;font-size:22px;letter-spacing:.08em;color:#b7b5a9}.lg{filter:drop-shadow(0 0 30px rgba(217,119,87,.5))}
  ${anim ? `.c>*{opacity:0;transform:translateY(18px);animation:up .9s cubic-bezier(.2,.7,.2,1) forwards}.c>*:nth-child(1){animation-delay:.3s}.c>*:nth-child(2){animation-delay:1.3s}.c>*:nth-child(3){animation-delay:2.6s}.c>*:nth-child(4){animation-delay:4.2s}.c>*:nth-child(5){animation-delay:6s}.c>*:nth-child(6){animation-delay:7.2s}
  @keyframes up{to{opacity:1;transform:none}} .ca{animation-name:up,glow!important;animation-duration:.9s,2.4s!important;animation-delay:6s,7s!important;animation-iteration-count:1,infinite!important}
  @keyframes glow{50%{box-shadow:0 0 40px rgba(217,119,87,.45)}}` : ""}
</style></head><body><div class="b">${RAIL(4)}<div class="c">
  <span class="lg">${mark(84)}</span>
  <p class="h" style="font-size:96px">Hollow is live.</p>
  <p class="h" style="font-size:58px"><span class="v">Your question goes through.</span> <span class="a">Your name doesn't.</span></p>
  <p class="sub" style="margin:0">${chat.length} chat models, plus image, video and music. Free on the daily trial during the beta.</p>
  <div class="ca"><span>CA</span><code>${esc(caText)}</code></div>
  <p class="url">getstatic.xyz</p>
</div>${FOOT("Public beta")}</div></body></html>`;
images["06-launch"] = LAUNCH(false);

// ---------- render ----------
const tmp = join(HERE, ".tmp"); mkdirSync(tmp, { recursive: true });
mkdirSync(join(OUT, "images"), { recursive: true }); mkdirSync(join(OUT, "videos"), { recursive: true });
const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
for (const [name, html] of Object.entries(images)) {
  if (!want(name)) continue;
  const file = join(tmp, `${name}.html`); writeFileSync(file, html);
  const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.2 });
  await p.goto(pathToFileURL(file).href); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(250);
  await p.screenshot({ path: join(OUT, "images", `${name}.png`) }); await p.close();
  console.log("image", name);
}

await b.close();
rmSync(tmp, { recursive: true, force: true });
