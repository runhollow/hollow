// Pulls the live numbers the new posts show from runhollow.xyz into src/h/data.json.  node fetch-hollow.mjs
import { writeFileSync } from "node:fs";
const API = "https://runhollow.xyz";
const j = async (p, init) => { const r = await fetch(API + p, init); if (!r.ok) throw new Error(`${p} ${r.status}`); return r.json(); };
const models = (await j("/v1/models")).data.filter((m) => m.hollow?.available && !m.id.startsWith("hollow-"));
const count = {}; for (const m of models) count[m.owned_by] = (count[m.owned_by] ?? 0) + 1;
const kinds = {}; for (const m of models) kinds[m.hollow.kind] = (kinds[m.hollow.kind] ?? 0) + 1;
const trial = await j("/api/trial/status").catch(() => ({}));
const status = await j("/_api/status").catch(() => ({}));
const chat = models.filter((m) => m.hollow.kind === "chat" && m.hollow.free_trial);
// a model that answers on the free trial today (the examples use it too)
const probe = chat.find((m) => m.id === "gemini-3.5-flash") ?? chat[0];
const out = await j("/v1/outgoing", { method: "POST", headers: { "content-type": "application/json", origin: API },
  body: JSON.stringify({ model: probe.id, messages: [{ role: "user", content: "hi" }], user: "you@example.com", metadata: { device: "laptop" } }) });
const data = {
  fetchedAt: new Date().toISOString(), site: "runhollow.xyz",
  total: models.length, makers: count, kinds, names: models.map((m) => m.hollow.name ?? m.id),
  trial: { chat: trial.chat_per_day ?? null, media: trial.media_per_day ?? null },
  epoch: status.last_epoch ?? null, build: status.build ?? null,
  outgoing: { host: new URL(out.request.url).host, adapter: out.host_adapter, kept: Object.keys(out.request.body), notSent: out.not_sent, dropped: out.dropped_fields, model: probe.hollow.name ?? probe.id },
};
writeFileSync("src/h/data.json", JSON.stringify(data, null, 2));
console.log(JSON.stringify({ total: data.total, makers: data.makers, kinds: data.kinds, trial: data.trial, epoch: data.epoch, out: data.outgoing }, null, 1));
