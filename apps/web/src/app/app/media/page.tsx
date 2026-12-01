"use client";
// Media jobs: priced per unit, held up front. Progress over SSE; the result downloads once, then it's deleted.
import { useEffect, useMemo, useState } from "react";
import { PageTitle } from "@/components/app/shell";
import { Empty, Money, Panel, StatusChip, ago } from "@/components/ui/bits";
import { toastError } from "@/components/ui/toast";
import { get, headers, post, toApiError } from "@/lib/api/client";
import type { MediaJob, MediaJobCreated } from "@/lib/api/types";
import { perMillion } from "@/lib/money";
import { useInvalidate, useModels } from "@/lib/queries";
import { useGuestTrial } from "@/lib/trial";
import { pickModel } from "@/lib/pick";

const HIST = "hollow.media.jobs";
type Local = { id: string; model: string; prompt: string; at: string; held?: string };

function JobRow({ j, onGone }: { j: Local; onGone: (id: string) => void }) {
  const [job, setJob] = useState<MediaJob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [mime, setMime] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let es: EventSource | null = null;
    get<MediaJob>(`/v1/media/jobs/${j.id}`).then((x) => {
      setJob(x);
      if (["queued", "running"].includes(x.status)) {
        es = new EventSource(`/v1/media/jobs/${j.id}/events`, { withCredentials: true });
        const on = (e: MessageEvent) => { try { setJob((p) => ({ ...(p ?? x), ...JSON.parse(e.data) })); } catch { /* keep last */ } };
        for (const t of ["progress", "succeeded", "failed"]) es.addEventListener(t, on as EventListener);
        es.addEventListener("succeeded", () => es?.close());
        es.addEventListener("failed", () => es?.close());
        es.onerror = () => { es?.close(); get<MediaJob>(`/v1/media/jobs/${j.id}`).then(setJob, () => {}); };
      }
    }, (e) => setErr(e.status === 404 ? "This job has expired or was already downloaded." : e.message));
    return () => es?.close();
  }, [j.id]);

  async function download() {
    try {
      const r = await fetch(`/v1/media/jobs/${j.id}/content`, { credentials: "same-origin", headers: headers() });
      if (!r.ok) throw await toApiError(r);
      const b = await r.blob();
      setMime(b.type);
      setUrl(URL.createObjectURL(b));
    } catch (e) { toastError(e); }
  }
  const st = job?.status ?? (err ? "expired" : "…");
  return (
    <li className="rule-t grid gap-3 p-4 sm:grid-cols-[1fr_auto] items-start">
      <div className="grid gap-1 min-w-0">
        <p className="text-strong truncate">{j.prompt}</p>
        <p className="muted" style={{ fontSize: "var(--step-micro)" }}>{j.model} · {ago(j.at)} · {j.id}{j.held && <> · held <Money v={j.held} /></>}</p>
        {job && ["queued", "running"].includes(job.status) && (
          <div className="mt-2" style={{ height: 4, background: "var(--bg-sunk)" }} role="progressbar" aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><div style={{ height: 4, width: `${Math.max(4, job.progress)}%`, background: "var(--accent)", transition: "width var(--d-3)" }} /></div>
        )}
        {job?.error && <p style={{ color: "var(--bad)" }}>{job.error}</p>}
        {err && <p className="muted">{err}</p>}
        {url && (mime.startsWith("image/") ? <img src={url} alt={j.prompt} className="mt-2 max-h-80 w-auto" style={{ minWidth: 96, minHeight: 96, imageRendering: "pixelated", border: "1px solid var(--line)" }} /> : mime.startsWith("video/") ? <video src={url} controls className="mt-2 max-h-80" /> : mime.startsWith("audio/") ? <audio src={url} controls className="mt-2" /> : <a href={url} download className="underline">Save file</a>)}
      </div>
      <div className="flex items-center gap-2">
        <StatusChip s={st} />
        {job?.status === "succeeded" && !url && <button className="pill pill-sm pill-primary" onClick={download} title="Single use: the file is deleted from Hollow once delivered">Download once</button>}
        {url && <a className="pill pill-sm" href={url} download={`${j.id}`}>Save</a>}
        <button className="pill pill-sm pill-ghost" onClick={() => onGone(j.id)} aria-label="Remove from this list">×</button>
      </div>
    </li>
  );
}

export default function Media() {
  const models = useModels();
  const inv = useInvalidate();
  const trial = useGuestTrial();
  const guest = trial.guest;
  const media = useMemo(() => (models.data?.data ?? []).filter((m) => ["image", "video", "audio"].includes(m.hollow.kind)), [models.data]);
  const [model, setModel] = useState("");
  useEffect(() => { if (!media.some((x) => x.id === model)) setModel(pickModel(media)?.id ?? ""); }, [media, model]);
  const [prompt, setPrompt] = useState("");
  const [seconds, setSeconds] = useState(5);
  const [n, setN] = useState(1);
  const [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState<Local[]>([]);
  useEffect(() => { try { setJobs(JSON.parse(localStorage.getItem(HIST) ?? "[]")); } catch { /* none */ } }, []);
  const save = (x: Local[]) => { setJobs(x); localStorage.setItem(HIST, JSON.stringify(x.slice(0, 30))); };
  const m = media.find((x) => x.id === model);
  const units = m?.hollow.kind === "video" ? seconds : m?.hollow.kind === "image" ? n : 1;

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (guest) await trial.ensure(); // a guest generates on the free trial: the puzzle's cookie pays
      const r = await post<MediaJobCreated>("/v1/media/generations", { model, prompt, ...(m?.hollow.kind === "video" ? { seconds } : {}), ...(m?.hollow.kind === "image" ? { n } : {}) });
      save([{ id: r.id, model, prompt, at: new Date().toISOString(), held: r.held.micro }, ...jobs]);
      setPrompt("");
      await inv(guest ? "trial" : "balance");
    } catch (x) { toastError(x); } finally { setBusy(false); }
  }

  return (
    <>
      <PageTitle title="Media studio">Images, video and audio. The price per unit is held when the job starts and settled when it finishes; a failed job is refunded. Results are kept for 60 minutes and can be downloaded once.</PageTitle>
      <div className="grid xl:grid-cols-[420px_minmax(0,1fr)] gap-6 items-start">
        <Panel title="New job">
          <form className="grid gap-4" onSubmit={start}>
            <label className="field"><span className="field-label">Model</span>
              <select className="select" value={model} onChange={(e) => setModel(e.target.value)}>{media.map((x) => <option key={x.id} value={x.id}>{x.hollow.name} · {x.hollow.kind}{x.hollow.available ? "" : " (unavailable)"}</option>)}</select>
            </label>
            <label className="field"><span className="field-label">Prompt</span><textarea className="textarea" required maxLength={4000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="A folded sheet of paper on a dark table, side light" /></label>
            {m?.hollow.kind === "video" && <label className="field"><span className="field-label">Seconds</span><input className="input" type="number" min={1} max={30} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} /></label>}
            {m?.hollow.kind === "image" && <label className="field"><span className="field-label">Images</span><input className="input" type="number" min={1} max={4} value={n} onChange={(e) => setN(Number(e.target.value))} /></label>}
            {m && (guest && m.hollow.free_trial
              ? <p className="muted num" style={{ fontSize: "var(--step-micro)" }}>Free, no wallet{trial.status?.started ? ` · ${trial.status.media_left} left today` : ""}</p>
              : <p className="muted num" style={{ fontSize: "var(--step-micro)" }}>{perMillion(m.hollow.price.per_unit ?? 0)} per {m.hollow.unit} × {units} = about ${((m.hollow.price.per_unit ?? 0) * units).toFixed(3)} held</p>)}
            <button className="pill pill-primary justify-self-start" disabled={busy || !prompt.trim() || !!trial.pow}>{busy ? "Starting…" : trial.pow ? "Preparing…" : "Generate"}</button>
          </form>
        </Panel>
        <Panel title="Jobs" pad={false}>
          {jobs.length === 0 ? <Empty title="No jobs yet">Jobs you start here are listed on this device only. Hollow keeps no list of your prompts.</Empty> : (
            <ul className="m-0 p-0" style={{ listStyle: "none" }}>{jobs.map((j) => <JobRow key={j.id} j={j} onGone={(id) => save(jobs.filter((x) => x.id !== id))} />)}</ul>
          )}
        </Panel>
      </div>
    </>
  );
}
