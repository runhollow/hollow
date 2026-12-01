// Pulls the live numbers the videos show from getstatic.xyz into src/data.json, and screenshots the site.
//   PW_FROM=<package.json with playwright> node fetch-data.mjs
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const API = "https://getstatic.xyz";
const j = async (p, init) => { const r = await fetch(API + p, init); if (!r.ok) throw new Error(`${p} ${r.status}`); return r.json(); };
const models = (await j("/v1/models")).data.filter((m) => m.hollow?.available && !m.id.startsWith("hollow-"));
const chat = models.filter((m) => m.hollow.kind === "chat");
const makers = {};
for (const m of chat) (makers[m.owned_by] ??= []).push(m.hollow.name ?? m.id);
const trial = await j("/api/trial/status");
const sample = chat.find((m) => /bolt/.test(m.id)) ?? chat[0];
const out = await j("/v1/outgoing", { method: "POST", headers: { "content-type": "application/json", origin: API },
  body: JSON.stringify({ model: sample.id, messages: [{ role: "user", content: "hi" }], user: "me@example.com", metadata: { device: "laptop" } }) });
const data = {
  fetchedAt: new Date().toISOString(),
  chat: chat.length, makers,
  image: models.filter((m) => m.hollow.kind === "image").length,
  video: models.filter((m) => m.hollow.kind === "video").length,
  music: models.filter((m) => m.hollow.kind === "audio").length,
  trialChats: trial.chat_per_day, trialMedia: trial.media_per_day,
  sample: { id: sample.id, name: sample.hollow.name ?? sample.id },
  outgoing: { host: new URL(out.request.url).host, path: new URL(out.request.url).pathname, auth: out.request.headers.Authorization, upstreamModel: out.request.body.model, notSent: out.not_sent, dropped: out.dropped_fields },
};
writeFileSync("src/data.json", JSON.stringify(data, null, 2));
console.log("data:", data.chat, "chat,", data.image, "image,", data.video, "video,", data.music, "music");
if (process.env.PW_FROM) {
  const { chromium } = createRequire(process.env.PW_FROM)("playwright");
  const b = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1.5 });
  await p.goto(API + "/", { waitUntil: "load" }); await p.waitForTimeout(6000);
  await p.screenshot({ path: "public/site-hero.png" });
  await b.close();
  console.log("screenshot: public/site-hero.png");
}
