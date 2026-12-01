// Renders the Hollow banners (X header, GitHub social preview, GitHub README) from one HTML template.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const require = createRequire(process.env.PW_FROM);
const { chromium } = require("playwright");

const [scratch, fonts, outDir] = process.argv.slice(2);
const d = JSON.parse(readFileSync(`${scratch}/mark.json`, "utf8")).d;
const f = (p) => pathToFileURL(`${fonts}/${p}`).href;
const mark = (s, c) => `<svg width="${s}" height="${s}" viewBox="-2 -2 68 68" fill="${c}"><path fill-rule="evenodd" d="${d}"/></svg>`;

const css = `
@font-face { font-family: G; src: url(${f("geist-sans/Geist-Light.woff2")}); font-weight: 300; }
@font-face { font-family: G; src: url(${f("geist-sans/Geist-Regular.woff2")}); font-weight: 400; }
@font-face { font-family: M; src: url(${f("geist-mono/GeistMono-Regular.woff2")}); font-weight: 400; }
@font-face { font-family: M; src: url(${f("geist-mono/GeistMono-Medium.woff2")}); font-weight: 500; }
* { box-sizing: border-box; margin: 0; }
body { width: var(--w); height: var(--h); overflow: hidden; background: #262624; color: #f1f1ef; font-family: G, sans-serif; -webkit-font-smoothing: antialiased; }
.b { position: relative; width: 100%; height: 100%; isolation: isolate; }
.field { position: absolute; inset: 0; background: url(var(--field)) center / cover; z-index: -2; }
.b::after { content: ""; position: absolute; inset: 0; z-index: -1; background: radial-gradient(var(--vig) at 50% 50%, rgba(38,38,36,.94) 0%, rgba(38,38,36,.6) 55%, rgba(38,38,36,.15) 100%); }
.mono { font-family: M, monospace; font-size: 13px; letter-spacing: .1em; text-transform: uppercase; color: #b7b5a9; }
.rail { position: absolute; left: var(--pad); right: var(--pad); top: var(--rail-top); display: flex; justify-content: space-between;
  background-image: repeating-linear-gradient(90deg, rgba(241,241,239,.2) 0 1px, transparent 1px 5px); background-size: 100% 6px; background-repeat: no-repeat; background-position: 0 50%; }
.rail span { background: #262624; padding: 0 10px; } .rail span:first-child { padding-left: 0; } .rail span:last-child { padding-right: 0; }
.rail .on { color: #d97757; }
.mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: var(--gap); padding-top: var(--mid-pad, 0); }
.brand { display: flex; align-items: center; gap: calc(var(--word) * .35); }
.brand svg { filter: drop-shadow(0 0 calc(var(--word) * .6) rgba(217,119,87,.5)); }
.word { font-size: var(--word); font-weight: 400; letter-spacing: -.02em; line-height: 1; }
.beta { font-family: M, monospace; font-weight: 500; font-size: 12px; letter-spacing: .12em; padding: .28em .55em; border: 1px solid rgba(230,181,98,.5); color: #e6b562; text-transform: uppercase; align-self: center; margin: 0 0 0 4px; }
.h { font-size: var(--hs); font-weight: 300; letter-spacing: -.035em; line-height: 1.02; }
.h .l { display: block; } .h .v { color: #9d8cf0; } .h .a { color: #e6b562; }
.sub { font-size: var(--ss); color: #b7b5a9; letter-spacing: -.01em; line-height: 1.4; max-width: 40ch; }
.chips { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
.chip { font-family: M, monospace; font-size: 12px; letter-spacing: .1em; text-transform: uppercase; padding: 6px 10px; border: 1px solid rgba(241,241,239,.18); background: rgba(38,38,36,.75); color: #b7b5a9; }
.chip b { font-weight: 500; margin-right: 8px; } .chip .c1 { color: #6aa9e0; } .chip .c2 { color: #e5534b; } .chip .c3 { color: #e6b562; } .chip .c4 { color: #9d8cf0; }
.foot { position: absolute; bottom: var(--foot); right: var(--pad); display: flex; gap: 18px; align-items: center; }
.foot i { width: 7px; height: 7px; background: #d97757; display: inline-block; margin-right: 8px; }
.tag { position: absolute; display: inline-flex; gap: 7px; align-items: center; padding: 2px 7px 2px 3px; border: 1px solid rgba(241,241,239,.18); background: rgba(38,38,36,.7); font-size: 11px; }
.tag i { width: 11px; height: 11px; border: 1px solid currentColor; display: grid; place-items: center; } .tag i::after { content: ""; width: 5px; height: 5px; background: currentColor; }
.tag.r { color: #e5534b; border-color: rgba(229,83,75,.5); }
`;

const RAIL = `<div class="rail mono"><span>ST/00</span><span class="on">01. Ask</span><span>02. Strip</span><span>03. Seal</span><span>04. Prove</span></div>`;
const HEAD = `<p class="h"><span class="l">Your question goes through.</span><span class="l"><span class="v">Your name</span> <span class="a">doesn't.</span></span></p>`;
const HEAD1 = `<p class="h">Your question goes through. <span class="v">Your name</span> <span class="a">doesn't.</span></p>`;
const SUB = `We pass the prompt on and drop the rest: your IP, your key, your wallet. Chats aren't stored on our servers. Free on a daily trial during the beta.`;
const TICK = `<div class="foot mono"><span><i></i>IP stripped from every call</span><span><i></i>Paid in stablecoins</span><span><i></i>Free models without a wallet</span></div>`;
const CHIPS = `<div class="chips"><span class="chip"><b class="c1">Chat</b>free models</span><span class="chip"><b class="c2">Video</b>clips &amp; music</span><span class="chip"><b class="c3">Image</b>media</span><span class="chip"><b class="c4">API</b>OpenAI &amp; Anthropic formats</span></div>`;

const variants = [
  { // X header. The avatar covers the lower left, and phones crop the top and bottom, so the content sits in the middle band.
    name: "hollow-x-header", w: 1500, h: 500, field: "field-x.png",
    vars: { "--pad": "56px", "--rail-top": "34px", "--word": "34px", "--hs": "70px", "--gap": "22px", "--vig": "48% 64%", "--foot": "30px", "--mid-pad": "8px" },
    body: `${RAIL}<div class="mid"><div class="brand">${mark(40, "#d97757")}<span class="word">Hollow</span><span class="beta">Beta</span></div>${HEAD}</div>
      ${TICK}
      <span class="tag mono r" style="left:250px;top:150px"><i></i>Your IP</span><span class="tag mono" style="right:210px;top:128px"><i></i>API key</span><span class="tag mono r" style="right:120px;top:330px"><i></i>Wallet</span>`,
  },
  { // GitHub repository social preview (Settings → Social preview). Keep it legible as a small link card.
    name: "hollow-github-social", w: 1280, h: 640, field: "field-gh.png",
    vars: { "--pad": "56px", "--rail-top": "44px", "--word": "36px", "--hs": "76px", "--ss": "21px", "--gap": "26px", "--vig": "54% 60%", "--foot": "40px", "--mid-pad": "20px" },
    body: `${RAIL}<div class="mid"><div class="brand">${mark(44, "#d97757")}<span class="word">Hollow</span><span class="beta">Beta</span></div>${HEAD}
      <p class="sub">${SUB}</p>${CHIPS}</div>
      <span class="tag mono r" style="left:110px;top:170px"><i></i>Your IP</span><span class="tag mono" style="right:120px;top:150px"><i></i>API key</span><span class="tag mono r" style="left:90px;bottom:110px"><i></i>Wallet</span><span class="tag mono" style="right:90px;bottom:120px"><i></i>Receipt</span><span class="tag mono r" style="left:70px;top:330px"><i></i>User field</span><span class="tag mono" style="right:70px;top:300px"><i></i>Pooled key</span>`,
  },
  { // GitHub README / profile banner: wide and short, sits at the top of a README.
    name: "hollow-github-readme", w: 1280, h: 320, field: "field-x.png",
    vars: { "--pad": "48px", "--rail-top": "30px", "--word": "30px", "--hs": "48px", "--gap": "18px", "--vig": "54% 74%", "--foot": "24px", "--mid-pad": "22px" },
    body: `${RAIL}<div class="mid"><div class="brand">${mark(36, "#d97757")}<span class="word">Hollow</span><span class="beta">Beta</span></div>${HEAD1}</div>`,
  },
];

const b = await chromium.launch({ channel: "chrome" });
for (const v of variants) {
  const vars = { ...v.vars, "--w": `${v.w}px`, "--h": `${v.h}px` };
  const style = Object.entries(vars).map(([k, x]) => `${k}:${x}`).join(";");
  const fieldUrl = pathToFileURL(`${scratch}/${v.field}`).href;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${css.replace("url(var(--field))", `url(${fieldUrl})`)}</style></head>
    <body style="${style}"><div class="b"><div class="field"></div>${v.body}</div></body></html>`;
  const file = `${scratch}/${v.name}.html`;
  writeFileSync(file, html);
  const p = await b.newPage({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 2 });
  await p.goto(pathToFileURL(file).href);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${outDir}/${v.name}@2x.png` });
  await p.setViewportSize({ width: v.w, height: v.h });
  const p1 = await b.newPage({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 1 });
  await p1.goto(pathToFileURL(file).href);
  await p1.evaluate(() => document.fonts.ready);
  await p1.waitForTimeout(300);
  await p1.screenshot({ path: `${outDir}/${v.name}.png` });
  console.log("rendered", v.name);
}
await b.close();
