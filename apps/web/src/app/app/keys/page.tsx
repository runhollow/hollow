"use client";
// API keys: one per app or agent, each with its own scopes, models, spend cap, rate limit and expiry.
// Hollow keeps only a keyed hash, so the full key is shown once. Revoking a key never touches the balance.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { Chip, Copy, Empty, ErrorState, Money, Panel, Rows, Stat, ago, when } from "@/components/ui/bits";
import { Dialog } from "@/components/ui/dialog";
import { toast, toastError } from "@/components/ui/toast";
import { del, patch, post } from "@/lib/api/client";
import type { ApiKey, NewKey } from "@/lib/api/types";
import { microFrom } from "@/lib/money";
import { useInvalidate, useKeys, useModels } from "@/lib/queries";
import { pickModel } from "@/lib/pick";

const SCOPES = [["inference", "Chat, messages, embeddings"], ["jobs", "Media jobs"], ["usage:read", "Read balance, usage and receipts"]] as const;
const EXPIRY = [["", "Never"], ["30", "In 30 days"], ["90", "In 90 days"], ["365", "In 1 year"]] as const;
const small = { fontSize: "var(--step-micro)" } as const;
const base = () => (typeof window === "undefined" ? "" : `${window.location.origin}/v1`);

type State = "live" | "paused" | "capped" | "expired" | "revoked";
function stateOf(k: ApiKey): State {
  if (k.revoked_at) return "revoked";
  if (k.expires_at && new Date(k.expires_at).getTime() < Date.now()) return "expired";
  if (k.cap && microFrom(k.cap) === 0n) return "paused";
  if (k.cap && microFrom(k.spent) + microFrom(k.reserved) >= microFrom(k.cap)) return "capped";
  return "live";
}
const STATE_CHIP: Record<State, [string, "ok" | "warn" | "bad" | undefined]> = {
  live: ["live", "ok"], paused: ["paused", "warn"], capped: ["cap reached", "bad"], expired: ["expired", "bad"], revoked: ["revoked", undefined],
};

function KeyForm({ initial, onDone }: { initial?: ApiKey; onDone: (k?: NewKey) => void }) {
  const models = useModels();
  const [name, setName] = useState(initial?.name ?? "");
  const [scopes, setScopes] = useState<string[]>(initial?.scopes ?? ["inference", "jobs"]);
  const [all, setAll] = useState(!initial?.models.length);
  const [allow, setAllow] = useState<string[]>(initial?.models ?? []);
  const [cap, setCap] = useState(initial?.cap ? String(initial.cap.usd) : initial ? "" : "20");
  const [rpm, setRpm] = useState(initial?.rate_limit_rpm ? String(initial.rate_limit_rpm) : "");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const capOk = cap === "" || /^\d+(\.\d{1,6})?$/.test(cap);
  const rpmOk = rpm === "" || (/^\d+$/.test(rpm) && Number(rpm) >= 1 && Number(rpm) <= 100_000);
  const modelsOk = all || allow.length > 0;
  const list = models.data?.data ?? [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!capOk || !rpmOk || !modelsOk) return;
    setBusy(true);
    try {
      const body = { name: name.trim() || "Untitled key", models: all ? [] : allow, cap_usd: cap === "" ? null : cap, rate_limit_rpm: rpm ? Number(rpm) : null };
      if (initial) { await patch(`/api/keys/${initial.id}`, body); toast("Key updated.", "ok"); onDone(); }
      else onDone(await post<NewKey>("/api/keys", { ...body, scopes, expires_days: days ? Number(days) : null }));
    } catch (x) { toastError(x); } finally { setBusy(false); }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="field"><label htmlFor="k-name">Name</label><input id="k-name" className="input" autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Laptop agent" /></div>
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="field"><label htmlFor="k-cap">Spend cap, USD in total</label><input id="k-cap" className="input num" inputMode="decimal" value={cap} aria-invalid={!capOk} aria-describedby="k-cap-h" onChange={(e) => setCap(e.target.value.trim())} placeholder="no cap" />
          <span id="k-cap-h" className={capOk ? "hint" : "err"}>{capOk ? "Empty for no cap. 0 pauses the key." : "A USD amount, up to 6 decimals"}</span></div>
        <div className="field"><label htmlFor="k-rpm">Requests per minute</label><input id="k-rpm" className="input num" inputMode="numeric" value={rpm} aria-invalid={!rpmOk} onChange={(e) => setRpm(e.target.value.trim())} placeholder="account default" /><span className={rpmOk ? "hint" : "err"}>{rpmOk ? "Per key, on top of the account limit" : "1 to 100,000"}</span></div>
        {!initial ? (
          <div className="field"><label htmlFor="k-exp">Expires</label><select id="k-exp" className="select" value={days} onChange={(e) => setDays(e.target.value)}>{EXPIRY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><span className="hint">Can&apos;t be changed later</span></div>
        ) : <div className="field"><span className="field-label">Expires</span><p className="muted" style={{ paddingTop: 8 }}>{initial.expires_at ? when(initial.expires_at) : "Never"}</p></div>}
      </div>
      {!initial && (
        <fieldset className="field border-0 p-0 m-0"><legend className="field-label mb-2">Scopes</legend>
          <div className="grid gap-2">{SCOPES.map(([s, d]) => <label key={s} className="check"><input type="checkbox" checked={scopes.includes(s)} onChange={(e) => setScopes(e.target.checked ? [...scopes, s] : scopes.filter((x) => x !== s))} /><code>{s}</code><span className="muted">{d}</span></label>)}</div>
        </fieldset>
      )}
      <fieldset className="field border-0 p-0 m-0"><legend className="field-label mb-2">Models</legend>
        <div className="flex flex-wrap gap-4 mb-2">
          <label className="check"><input type="radio" name="k-models" checked={all} onChange={() => setAll(true)} />All models, including new ones</label>
          <label className="check"><input type="radio" name="k-models" checked={!all} onChange={() => setAll(false)} />Only these</label>
        </div>
        {!all && (
          <div className="grid sm:grid-cols-2 gap-2 max-h-52 overflow-auto panel p-3">
            {list.map((m) => <label key={m.id} className="check"><input type="checkbox" checked={allow.includes(m.id)} onChange={(e) => setAllow(e.target.checked ? [...allow, m.id] : allow.filter((x) => x !== m.id))} />{m.hollow.name} <span className="muted capitalize" style={small}>{m.hollow.kind}</span></label>)}
          </div>
        )}
        {!modelsOk && tried && <span className="err">Pick at least one model, or allow all.</span>}
      </fieldset>
      <div className="flex justify-end gap-2">
        <button type="button" className="pill pill-ghost" onClick={() => onDone()}>Cancel</button>
        <button className="pill pill-primary" disabled={busy || !capOk || !rpmOk || (tried && !modelsOk) || (!initial && scopes.length === 0)}>{busy ? "Saving…" : initial ? "Save changes" : "Create key"}</button>
      </div>
    </form>
  );
}

function Reveal({ k, onClose }: { k: NewKey; onClose: () => void }) {
  const [saved, setSaved] = useState(false);
  const curl = `curl ${base()}/models -H "Authorization: Bearer ${k.key}"`;
  return (
    <Dialog open onOpenChange={() => saved && onClose()} title="Your new key" dismissable={saved} description="Copy it now. Hollow keeps only a keyed hash, so this is the only time the whole key is shown.">
      <pre className="code break-all whitespace-pre-wrap" style={{ fontSize: "var(--step-body)" }}>{k.key}</pre>
      <div className="flex flex-wrap items-center gap-3"><Copy text={k.key} label="Copy key" /><Copy text={curl} label="Copy as curl" /><span className="muted" style={small}>Prefix <code>{k.prefix}</code></span></div>
      <label className="check"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />I&apos;ve stored this key somewhere safe</label>
      <button className="pill pill-primary justify-self-start" disabled={!saved} onClick={onClose}>Done</button>
    </Dialog>
  );
}

function sample(lang: string, model: string) {
  const b = base();
  if (lang === "python") return `import os
from openai import OpenAI\nclient = OpenAI(base_url="${b}", api_key=os.environ["HOLLOW_KEY"])\nr = client.chat.completions.create(model="${model}", messages=[{"role": "user", "content": "hello"}])\nprint(r.choices[0].message.content)`;
  if (lang === "js") return `import OpenAI from "openai";\nconst client = new OpenAI({ baseURL: "${b}", apiKey: process.env.HOLLOW_KEY });\nconst r = await client.chat.completions.create({ model: "${model}", messages: [{ role: "user", content: "hello" }] });\nconsole.log(r.choices[0].message.content);`;
  return `curl ${b}/chat/completions \\\n  -H "Authorization: Bearer $HOLLOW_KEY" -H "content-type: application/json" \\\n  -d '{"model":"${model}","messages":[{"role":"user","content":"hello"}]}'`;
}

export default function Keys() {
  const q = useKeys();
  const inv = useInvalidate();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ApiKey | null>(null);
  const [fresh, setFresh] = useState<NewKey | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const [lang, setLang] = useState("curl");
  const [code, setCode] = useState("");
  const models = useModels();
  const model = pickModel((models.data?.data ?? []).filter((m) => m.hollow.kind === "chat"))?.id ?? "MODEL_ID";
  useEffect(() => setCode(sample(lang, model)), [lang, model]);

  // "New key" from the console rail (N) or a link with ?new=1
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new") === "1") { setCreating(true); history.replaceState(null, "", "/app/keys"); }
    const on = () => setCreating(true);
    window.addEventListener("hollow:new-key", on);
    return () => window.removeEventListener("hollow:new-key", on);
  }, []);
  // An account with no keys at all opens on the form, once.
  const first = useRef(true);
  useEffect(() => { if (q.data && first.current) { first.current = false; if (!q.data.data.length) setCreating(true); } }, [q.data]);

  const all = q.data?.data ?? [];
  const live = all.filter((k) => !k.revoked_at);
  const revoked = all.length - live.length;
  const shown = showRevoked ? all : live;
  const spent = live.reduce((a, k) => a + microFrom(k.spent), 0n);
  const held = live.reduce((a, k) => a + microFrom(k.reserved), 0n);
  const lastUsed = live.map((k) => k.last_used_at).filter(Boolean).sort().at(-1) ?? null;
  const working = live.filter((k) => stateOf(k) === "live").length;

  return (
    <>
      <PageTitle title="API keys" aside={
        <div className="flex flex-wrap items-center gap-3">
          {revoked > 0 && <label className="check" style={small}><input type="checkbox" checked={showRevoked} onChange={(e) => setShowRevoked(e.target.checked)} />Show revoked ({revoked})</label>}
          <button className="pill pill-primary" onClick={() => setCreating(true)}>New key <kbd className="num" style={{ fontSize: "var(--step-micro)", opacity: 0.7, border: "1px solid currentColor", borderRadius: 4, padding: "0 5px" }}>N</kbd></button>
        </div>
      }>
        Give each app or agent its own key, with its own spend cap, models, rate limit and expiry. Use it as <code>Authorization: Bearer vl_…</code> on any <code>/v1</code> call. Revoking a key never touches your balance.
      </PageTitle>

      <div className="panel grid sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Live keys" value={q.data ? live.length : "…"} sub={q.data ? `${working} working · ${live.filter((k) => k.cap).length} with a spend cap` : null} />
        <div className="sm:rule-l max-sm:rule-t"><Stat label="Spent through keys" value={q.data ? <Money v={spent} /> : "…"} sub="since each key was made" /></div>
        <div className="xl:rule-l max-xl:rule-t"><Stat label="Held right now" value={q.data ? <Money v={held} /> : "…"} sub="by calls still running, counts toward caps" /></div>
        <div className="sm:rule-l max-xl:rule-t"><Stat label="Last used" value={<span style={{ fontSize: "0.7em" }}>{q.data ? (lastUsed ? ago(lastUsed) : "Never") : "…"}</span>} sub={lastUsed ? when(lastUsed) : "across all live keys"} /></div>
      </div>

      <Panel title="Your keys" pad={false} aside={<span className="muted num" style={small}>{q.data ? `${shown.length} shown` : ""}</span>}>
        {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={4} /> : shown.length === 0 ? (
          <Empty title={revoked ? "No live keys" : "No keys yet"} action={<button className="pill pill-primary" onClick={() => setCreating(true)}>Create a key</button>}>Make one for each app that calls Hollow. The playground and chat work without one; they bill your session.</Empty>
        ) : (
          <div className="overflow-x-auto"><table className="table" style={{ minWidth: 980 }}>
            <thead><tr><th>Name</th><th>Key</th><th>Scopes</th><th>Models</th><th style={{ width: 210 }}>Spent of cap</th><th className="r">RPM</th><th>Created</th><th>Last used</th><th>Expires</th><th /></tr></thead>
            <tbody>{shown.map((k) => {
              const st = stateOf(k);
              const used = microFrom(k.spent) + microFrom(k.reserved), cap = k.cap ? microFrom(k.cap) : 0n;
              const pct = cap ? Math.min(100, Number((used * 1000n) / cap) / 10) : 0;
              const [label, tone] = STATE_CHIP[st];
              return (
                <tr key={k.id} style={st === "revoked" ? { opacity: 0.55 } : undefined}>
                  <td><span className="text-strong">{k.name}</span> {st !== "live" && <Chip tone={tone}>{label}</Chip>}</td>
                  <td><code>{k.prefix}</code></td>
                  <td><div className="flex flex-wrap gap-1">{k.scopes.map((s) => <Chip key={s}>{s}</Chip>)}</div></td>
                  <td className="muted" title={k.models.join(", ")}>{k.models.length ? `${k.models.length} model${k.models.length > 1 ? "s" : ""}` : "All"}</td>
                  <td>
                    <div className="grid gap-1"><span className="num" style={small}><Money v={k.spent} />{microFrom(k.reserved) > 0n && <span className="muted"> + <Money v={k.reserved} /> held</span>}{k.cap ? <span className="muted"> of <Money v={k.cap} /></span> : <span className="muted"> · no cap</span>}</span>
                      {k.cap && cap > 0n && <div style={{ height: 4, background: "var(--bg-sunk)", borderRadius: 2 }} role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${k.name}: share of cap used`}><div style={{ height: 4, borderRadius: 2, width: `${Math.max(pct, 1)}%`, background: pct >= 90 ? "var(--bad)" : pct >= 70 ? "var(--warn)" : "var(--accent)" }} /></div>}</div>
                  </td>
                  <td className="r num">{k.rate_limit_rpm ?? <span className="muted">default</span>}</td>
                  <td className="muted whitespace-nowrap">{ago(k.created_at)}</td>
                  <td className="muted whitespace-nowrap">{k.last_used_at ? ago(k.last_used_at) : "Never"}</td>
                  <td className="muted whitespace-nowrap">{st === "revoked" ? `revoked ${ago(k.revoked_at)}` : k.expires_at ? when(k.expires_at) : "Never"}</td>
                  <td className="whitespace-nowrap r">{st !== "revoked" && <><button className="pill pill-sm" onClick={() => setEditing(k)}>Edit</button> <button className="pill pill-sm pill-ghost" style={{ color: "var(--bad)" }} onClick={() => setRevoking(k)}>Revoke</button></>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </Panel>

      <div className="grid gap-3 lg:grid-cols-12 items-start">
        <Panel title="Call it" className="lg:col-span-8" aside={<select aria-label="Language" className="select" style={{ minHeight: 30, width: "auto", padding: "0.2rem 0.4rem" }} value={lang} onChange={(e) => setLang(e.target.value)}><option value="curl">curl</option><option value="python">Python</option><option value="js">JavaScript</option></select>}>
          <div className="relative"><pre className="code" style={small}>{code}</pre>{code && <div className="absolute right-2 top-2"><Copy text={code} /></div>}</div>
          <p className="muted mt-3" style={small}>OpenAI-compatible, so any OpenAI SDK works with the base URL swapped. Every reply carries a <code>hollow</code> receipt; the call shows up in <Link href="/app/logs" className="underline underline-offset-4">Logs</Link> under the key&apos;s name.</p>
        </Panel>
        <Panel title="How caps work" className="lg:col-span-4">
          <ul className="m-0 p-0 grid gap-2 muted" style={{ listStyle: "none", fontSize: "var(--step-small)" }}>
            <li>A call reserves its worst-case price first, so the cap counts what open calls hold. Parallel requests can&apos;t go over it.</li>
            <li>When a call settles, the unused part of the hold goes back, to the key and to your balance.</li>
            <li>A cap of 0 pauses a key without revoking it. Raise it to resume.</li>
            <li>Revoked keys stop at once and can&apos;t be restored.</li>
          </ul>
        </Panel>
      </div>

      <Dialog open={creating} onOpenChange={setCreating} title="New key" wide>
        <KeyForm onDone={async (k) => { setCreating(false); if (k) { setFresh(k); await inv("keys"); } }} />
      </Dialog>
      {editing && <Dialog open onOpenChange={(o) => !o && setEditing(null)} title={`Edit ${editing.name}`} wide><KeyForm initial={editing} onDone={async () => { setEditing(null); await inv("keys"); }} /></Dialog>}
      {fresh && <Reveal k={fresh} onClose={() => setFresh(null)} />}
      {revoking && (
        <Dialog open onOpenChange={(o) => !o && setRevoking(null)} title={`Revoke ${revoking.name}?`} description={<>Calls using <code>{revoking.prefix}</code> stop working at once. This can&apos;t be undone; to stop it for a while, set its cap to 0 instead.</>}>
          <div className="flex gap-2"><button className="pill pill-danger" onClick={async () => { try { await del(`/api/keys/${revoking.id}`); toast("Key revoked.", "ok"); setRevoking(null); await inv("keys"); } catch (x) { toastError(x); } }}>Revoke key</button><button className="pill" onClick={() => setRevoking(null)}>Cancel</button></div>
        </Dialog>
      )}
    </>
  );
}
