"use client";
import { useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { Copy, Empty, ErrorState, Panel, Rows, ago } from "@/components/ui/bits";
import { Dialog } from "@/components/ui/dialog";
import { toast, toastError } from "@/components/ui/toast";
import { del, post } from "@/lib/api/client";
import type { NewWebhook } from "@/lib/api/types";
import { useInvalidate, useWebhooks } from "@/lib/queries";

const VERIFY = `import { createHmac, timingSafeEqual } from "node:crypto";

// header: hollow-signature: t=<unix>,v1=<hex>
export function verify(secret, header, rawBody, toleranceSec = 300) {
  const p = Object.fromEntries(header.split(",").map((kv) => kv.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(p.t)) > toleranceSec) return false;
  const want = createHmac("sha256", secret).update(\`\${p.t}.\${rawBody}\`).digest();
  const got = Buffer.from(p.v1 ?? "", "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}`;

export default function Webhooks() {
  const q = useWebhooks();
  const inv = useInvalidate();
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [fresh, setFresh] = useState<NewWebhook | null>(null);
  const [showJob, setShowJob] = useState(false);
  const all = q.data?.events ?? [];

  async function create(e: React.FormEvent) {
    e.preventDefault();
    try { const r = await post<NewWebhook>("/api/webhooks", { url, events }); setFresh(r); setUrl(""); setEvents([]); await inv("webhooks"); }
    catch (x) { toastError(x); }
  }

  return (
    <>
      <PageTitle title="Webhooks">Hollow posts events to your HTTPS endpoint, signed with a secret only you and Hollow know.</PageTitle>
      <div className="grid xl:grid-cols-[minmax(0,1fr)_480px] gap-6 items-start">
        <div className="grid gap-6">
          <Panel title="Endpoints" pad={false}>
            {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : !q.data ? <Rows n={2} /> : q.data.data.length === 0 ? <Empty title="No endpoints yet" /> : (
              <table className="table"><thead><tr><th>URL</th><th>Events</th><th>Added</th><th /></tr></thead>
                <tbody>{q.data.data.map((w) => (
                  <tr key={w.id}><td className="break-all text-strong">{w.url}</td><td><div className="flex flex-wrap gap-1">{w.events.map((x) => <span key={x} className="chip">{x}</span>)}</div></td><td className="muted">{ago(w.created_at)}</td>
                    <td className="r"><button className="pill pill-sm pill-danger" onClick={async () => { try { await del(`/api/webhooks/${w.id}`); toast("Endpoint removed.", "ok"); await inv("webhooks"); } catch (x) { toastError(x); } }}>Remove</button></td></tr>
                ))}</tbody>
              </table>
            )}
          </Panel>
          <Panel title="Add an endpoint">
            <form className="grid gap-4" onSubmit={create}>
              <label className="field"><span className="field-label">URL</span><input className="input" type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/hollow-hook" /><span className="hint">Public HTTPS only; private and local addresses are refused.</span></label>
              <fieldset className="field border-0 p-0 m-0"><legend className="field-label mb-2">Events</legend>
                <div className="grid sm:grid-cols-2 gap-2">{all.map((ev) => <label key={ev} className="check"><input type="checkbox" checked={events.includes(ev)} onChange={(e) => setEvents(e.target.checked ? [...events, ev] : events.filter((x) => x !== ev))} /><code>{ev}</code></label>)}</div>
              </fieldset>
              <button className="pill pill-primary justify-self-start" disabled={!url || events.length === 0}>Add endpoint</button>
            </form>
          </Panel>
        </div>
        <div className="grid gap-6">
          <Panel title="Verify the signature" aside={<Copy text={VERIFY} />}><pre className="code" style={{ fontSize: "var(--step-micro)" }}>{VERIFY}</pre></Panel>
          <Panel title="Per-job callbacks">
            <p className="muted mb-3">A media job&apos;s <code>webhook_url</code> is signed with this account&apos;s job secret, not an endpoint secret.</p>
            {q.data && (showJob ? <div className="flex flex-wrap items-center gap-2"><code className="break-all">{q.data.job_webhook_secret}</code><Copy text={q.data.job_webhook_secret} /></div> : <button className="pill pill-sm" onClick={() => setShowJob(true)}>Reveal job secret</button>)}
          </Panel>
        </div>
      </div>
      {fresh && (
        <Dialog open onOpenChange={() => setFresh(null)} title="Endpoint added" description="Copy the signing secret now. It isn't shown again.">
          <pre className="code break-all whitespace-pre-wrap">{fresh.secret}</pre>
          <div className="flex gap-2"><Copy text={fresh.secret} label="Copy secret" /><button className="pill pill-primary" onClick={() => setFresh(null)}>Done</button></div>
        </Dialog>
      )}
    </>
  );
}
