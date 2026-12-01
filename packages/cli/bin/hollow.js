#!/usr/bin/env node
// hollow: chat with any model through Hollow, from the terminal. No dependencies; Node 18+.
//
//   hollow                      interactive chat (/models, /model <id>, /new, /exit)
//   hollow "your question"      ask once and print the answer (also reads piped stdin)
//   hollow models               list the chat models
//   hollow login [api-key]      use an API key (paid models); without one it opens the key page. No key: the free daily trial
//   hollow logout               forget the key and the trial
//   hollow config url <url>     point at another Hollow (default https://runhollow.xyz, or HOLLOW_URL)
//   options: -m, --model <id>   --url <url>   -h, --help   -v, --version
//
// Without a key, the CLI starts the free trial the same way the website does: it solves a small proof-of-work
// puzzle once and keeps the trial token in its config file (readable by you only).
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { solve } from "../pow.js";

const VERSION = "0.1.0";
const DIR = process.env.HOLLOW_CONFIG_DIR ?? (process.platform === "win32" ? join(process.env.APPDATA ?? homedir(), "hollow") : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "hollow"));
const FILE = join(DIR, "config.json");
const tty = process.stdout.isTTY;
const dim = (s) => (tty ? `\x1b[2m${s}\x1b[22m` : s);
const bold = (s) => (tty ? `\x1b[1m${s}\x1b[22m` : s);

const load = () => { try { return JSON.parse(readFileSync(FILE, "utf8")); } catch { return {}; } };
const save = (c) => {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(c, null, 2), { mode: 0o600 });
  try { chmodSync(FILE, 0o600); } catch { /* not supported on every filesystem */ }
};

// ---- args ----
const argv = process.argv.slice(2);
const opt = (short, long) => { const i = argv.findIndex((a) => a === short || a === long); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const flag = (...names) => { const i = argv.findIndex((a) => names.includes(a)); if (i < 0) return false; argv.splice(i, 1); return true; };
if (flag("-h", "--help")) { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 12).map((l) => l.replace(/^\/\/ ?/, "")).join("\n")); process.exit(0); }
if (flag("-v", "--version")) { console.log(VERSION); process.exit(0); }
let cfg = load();
const base = (opt(undefined, "--url") ?? process.env.HOLLOW_URL ?? cfg.url ?? "https://runhollow.xyz").replace(/\/+$/, "");
let model = opt("-m", "--model") ?? process.env.HOLLOW_MODEL ?? cfg.model;
const key = process.env.HOLLOW_API_KEY ?? cfg.key;

// best effort: open a link in the default browser; the link is printed either way
function openUrl(url) {
  if (!tty || process.env.CI) return;
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  try { spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref(); } catch { /* no browser here */ }
}

// ---- http ----
async function api(path, init = {}) {
  const headers = { "content-type": "application/json", "user-agent": `hollow-cli/${VERSION}`, ...(init.headers ?? {}) };
  if (key) headers.authorization = `Bearer ${key}`;
  else if (cfg.trial) headers.cookie = `hollow_trial=${cfg.trial}`;
  let r;
  try { r = await fetch(base + path, { ...init, headers }); }
  catch (e) { throw new Error(`Can't reach Hollow at ${base} (${e.cause?.code ?? e.message}). Set the address with: hollow config url <url>`); }
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    const err = new Error(j.error?.message ?? `${r.status} ${r.statusText}`);
    err.code = j.error?.code ?? j.error?.type;
    throw err;
  }
  return r;
}

// ---- free trial ----
async function ensureTrial() {
  if (key || cfg.trial) return;
  process.stderr.write(dim("Starting the free trial (solving a small puzzle once)… "));
  const c = await (await api("/api/trial/challenge")).json();
  const nonce = solve(c.salt, c.bits);
  const r = await api("/api/trial/start", { method: "POST", body: JSON.stringify({ id: c.id, nonce }) });
  const cookies = r.headers.getSetCookie?.() ?? [r.headers.get("set-cookie") ?? ""];
  const tok = cookies.map((s) => /(?:^|;\s*)hollow_trial=([^;]+)/.exec(s)?.[1]).find(Boolean);
  if (!tok) throw new Error("The trial started but no trial token came back");
  cfg = { ...cfg, trial: tok };
  save(cfg);
  process.stderr.write(dim("done.\n"));
}

// ---- models ----
async function chatModels() {
  const { data } = await (await api("/v1/models")).json();
  return data.filter((m) => m.hollow?.kind === "chat" && m.hollow.tier === "anonymized" && !m.id.startsWith("hollow-"));
}
const usable = (m) => m.hollow.available && (key || m.hollow.free_trial);
async function pickModel() {
  if (model) return model;
  const list = (await chatModels()).filter(usable).sort((a, b) => (a.hollow.price.output_per_1m ?? 0) - (b.hollow.price.output_per_1m ?? 0));
  if (!list.length) throw new Error("No chat model is available right now");
  return (model = list[0].id);
}

// ---- one answer, streamed to stdout ----
async function ask(messages, signal) {
  await ensureTrial();
  const id = await pickModel();
  let r;
  try { r = await api("/v1/chat/completions", { method: "POST", signal, body: JSON.stringify({ model: id, messages, stream: true, max_tokens: 2048 }) }); }
  catch (e) {
    // a trial token the server no longer knows: drop it and start a fresh one, once
    if (!key && cfg.trial && /unauthenticated/.test(e.code ?? "")) { cfg = { ...cfg, trial: undefined }; save(cfg); return ask(messages, signal); }
    if (e.code === "trial_exhausted") throw new Error("That's today's free prompts. They come back at midnight UTC, or use an API key: hollow login <key>");
    throw e;
  }
  const dec = new TextDecoder();
  let buf = "", text = "", usage;
  for await (const chunk of r.body) {
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      for (const line of block.split("\n")) {
        if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
        let j; try { j = JSON.parse(line.slice(6)); } catch { continue; }
        if (j.error) throw new Error(typeof j.error === "string" ? j.error : j.error.message ?? "The stream failed");
        const t = j.choices?.[0]?.delta?.content;
        if (t) { process.stdout.write(t); text += t; }
        if (j.usage) usage = j.usage;
      }
    }
  }
  process.stdout.write("\n");
  if (tty) process.stderr.write(dim(`${id}${usage ? ` · ${usage.prompt_tokens} in · ${usage.completion_tokens} out` : ""}${key ? "" : " · free trial"}\n`));
  return text;
}

// ---- interactive ----
async function repl() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  console.log(`${bold("HOLLOW")} ${dim(`· ask any model, stay nameless · ${base}`)}`);
  console.log(dim("/models  /model <id>  /new  /exit   (Ctrl+C stops an answer)\n"));
  const history = [];
  let ac = null;
  rl.on("SIGINT", () => { if (ac) ac.abort(); else { rl.close(); process.exit(0); } });
  for (;;) {
    let q;
    try { q = (await rl.question(bold("› "))).trim(); } catch { break; }
    if (!q) continue;
    if (q === "/exit" || q === "/quit") break;
    if (q === "/new") { history.length = 0; console.log(dim("New chat.")); continue; }
    if (q === "/models") { await listModels().catch((e) => console.error(e.message)); continue; }
    if (q.startsWith("/model")) { const id = q.split(/\s+/)[1]; if (id) { model = id; cfg = { ...cfg, model: id }; save(cfg); } console.log(dim(`Model: ${model ?? (await pickModel())}`)); continue; }
    history.push({ role: "user", content: q });
    ac = new AbortController();
    try { history.push({ role: "assistant", content: await ask(history, ac.signal) }); }
    catch (e) { history.pop(); console.error(e.name === "AbortError" ? dim("\n(stopped)") : `\n${e.message}`); }
    ac = null;
    console.log();
  }
  rl.close();
}

async function listModels() {
  const list = await chatModels();
  const w = Math.max(...list.map((m) => m.id.length));
  for (const m of list.sort((a, b) => a.owned_by.localeCompare(b.owned_by) || a.id.localeCompare(b.id))) {
    const price = !m.hollow.available ? "offline" : !key && m.hollow.free_trial ? "free" : !key ? "needs a key" : `$${m.hollow.price.output_per_1m}/1M out`;
    console.log(`${m.id.padEnd(w)}  ${dim(m.owned_by.padEnd(10))}  ${price}${m.id === model ? bold("  ← current") : ""}`);
  }
}

const readStdin = async () => { let s = ""; for await (const c of process.stdin) s += c; return s; };

async function main() {
  const [cmd, ...rest] = argv;
  if (cmd === "models") return listModels();
  if (cmd === "login") {
    let k = rest[0];
    if (!k) {
      const url = `${base}/app/keys`;
      console.log(`Make an API key here, then paste it below:
  ${bold(url)}`);
      openUrl(url);
      if (!process.stdin.isTTY) throw new Error("Usage: hollow login <api-key>");
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      k = (await rl.question("API key: ")).trim();
      rl.close();
      if (!k) throw new Error("No key given. Nothing saved.");
    }
    cfg = { ...cfg, key: k }; save(cfg); return console.log(`Saved the key to ${FILE}.`);
  }
  if (cmd === "logout") { delete cfg.key; delete cfg.trial; save(cfg); return console.log("Forgot the key and the trial."); }
  if (cmd === "config") {
    if (rest[0] === "url" && rest[1]) { cfg = { ...cfg, url: rest[1].replace(/\/+$/, "") }; save(cfg); return console.log(`Hollow URL: ${cfg.url}`); }
    return console.log(JSON.stringify({ url: base, model: model ?? null, key: key ? "set" : "not set", trial: cfg.trial ? "started" : "not started", file: FILE }, null, 2));
  }
  const q = (cmd === "ask" || cmd === "chat" ? rest : argv).join(" ").trim();
  const piped = !process.stdin.isTTY ? (await readStdin()).trim() : "";
  const prompt = [q, piped].filter(Boolean).join("\n\n");
  if (prompt) { await ask([{ role: "user", content: prompt }]); return; }
  return repl();
}

main().catch((e) => { console.error(e.message); process.exit(1); });
