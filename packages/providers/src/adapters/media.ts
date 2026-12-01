// Media hosts. MockMedia for dev/tests; KieMedia for kie.ai (create task → poll → download once), with a
// balance guard so a job the host account can't pay for is refused before anything is held.
import type { MediaAdapter, MediaKind } from "../types";

// 1x1 transparent PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

export class MockMedia implements MediaAdapter {
  readonly name = "mockmedia";
  constructor(private delayMs = 20) {}
  configured() { return true; }
  affords() { return true; }
  async generate(_m: string, kind: MediaKind, prompt: string, _u: number, onProgress: (p: number) => void, signal: AbortSignal) {
    for (const p of [25, 50, 75]) {
      if (signal.aborted) throw new Error("aborted");
      await new Promise((r) => setTimeout(r, this.delayMs));
      onProgress(p);
    }
    if (prompt.includes("[[fail]]")) throw new Error("The media host could not make this. Nothing was charged.");
    if (prompt.includes("[[crash]]")) throw Object.assign(new Error("worker crashed"), { retryable: true });
    return kind === "image" ? { file: PNG, mime: "image/png" } : { file: Buffer.from(`mock ${kind}`), mime: kind === "video" ? "video/mp4" : "audio/mpeg" };
  }
}

const NVIDIA_GENAI = "https://ai.api.nvidia.com/v1/genai";

/** Request body for an NVIDIA hosted image model (synchronous: one POST returns the image as base64). */
export function nvidiaImageBody(model: string, prompt: string) {
  if (model.startsWith("black-forest-labs/flux")) return { prompt: prompt.slice(0, 2000), width: 1024, height: 1024, steps: 4 };
  throw new Error(`No NVIDIA image request is set up for ${model}`);
}

/** NVIDIA API catalog image models (build.nvidia.com), on the same key as the NVIDIA chat models. Images only. */
export class NvidiaMedia implements MediaAdapter {
  readonly name = "nvidia";
  constructor(private apiKey: string, private timeoutMs = 90_000) {}
  configured() { return !!this.apiKey; }
  async generate(model: string, kind: MediaKind, prompt: string, _u: number, onProgress: (p: number) => void, signal: AbortSignal) {
    if (kind !== "image") throw new Error("This host only makes images. Nothing was charged.");
    onProgress(10);
    const r = await fetch(`${NVIDIA_GENAI}/${model}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(nvidiaImageBody(model, prompt)),
      signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]),
    }).catch(() => { throw Object.assign(new Error("The media host could not be reached. Nothing was charged."), { retryable: true }); });
    const j = (await r.json().catch(() => ({}))) as { artifacts?: { base64?: string; finishReason?: string }[]; detail?: unknown };
    if (r.status === 429 || r.status >= 500) throw Object.assign(new Error(`The media host is busy (${r.status}). Nothing was charged.`), { retryable: true });
    if (!r.ok) throw new Error(`The media host refused the job (${r.status}). Nothing was charged.`);
    const a = j.artifacts?.[0];
    if (a?.finishReason && a.finishReason !== "SUCCESS") throw new Error("The media host declined this prompt. Nothing was charged.");
    if (!a?.base64) throw new Error("The media host finished without a file. Nothing was charged.");
    const file = Buffer.from(a.base64, "base64");
    const mime = file[0] === 0x89 ? "image/png" : file[0] === 0xff ? "image/jpeg" : "image/webp";
    return { file, mime };
  }
}

const KIE = "https://api.kie.ai/api/v1";
// Credits per job (kie.ai pricing); used only for the balance guard.
const CREDITS: Record<string, (units: number) => number> = {
  "z-image": () => 0.8,
  "nano-banana-2-lite": () => 4,
  "bytedance/seedance-2-fast": (s) => 24.8 * s,
  "ai-music-api/generate": () => 12,
};

export function kieTask(model: string, prompt: string, units: number) {
  switch (model) {
    case "z-image": return { model, input: { prompt: prompt.slice(0, 1000), aspect_ratio: "1:1", nsfw_checker: true } };
    case "nano-banana-2-lite": return { model, input: { prompt, aspect_ratio: "1:1" } };
    case "bytedance/seedance-2-fast": return { model, input: { prompt, resolution: "720p", aspect_ratio: "16:9", duration: units, generate_audio: true, nsfw_checker: true } };
    case "ai-music-api/generate": return { model, input: { custom_mode: false, instrumental: false, model: "V6_MINI", prompt: prompt.slice(0, 3000), style: prompt.slice(0, 200) } };
    default: throw new Error(`No kie.ai task is set up for ${model}`);
  }
}
export function kieResultUrl(resultJson: string | undefined) {
  const r = JSON.parse(resultJson || "{}") as { resultUrls?: string[]; data?: { audio_url?: string }[] };
  return r.resultUrls?.[0] ?? r.data?.find((t) => t.audio_url)?.audio_url ?? null;
}

export class KieMedia implements MediaAdapter {
  readonly name = "kie";
  private credits: number | null = null;
  constructor(private apiKey: string, private pollMs = 3000, private deadlineMs = 12 * 60_000) {}
  configured() { return !!this.apiKey; }

  private async call(path: string, init?: RequestInit) {
    const r = await fetch(KIE + path, { ...init, headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000) })
      .catch(() => { throw Object.assign(new Error("The media host could not be reached. Nothing was charged."), { retryable: true }); });
    const j = (await r.json().catch(() => ({}))) as { code?: number; msg?: string; data?: unknown };
    if (j.code === 402) throw new Error("The media host is out of credit on our side. Nothing was charged.");
    if (j.code !== 200) throw new Error(`The media host refused the job (${j.code ?? r.status}). Nothing was charged.`);
    return j.data;
  }
  async refreshBalance() {
    try { const d = await this.call("/chat/credit"); this.credits = typeof d === "number" ? d : null; } catch { this.credits = null; }
  }
  /** Unknown balance counts as enough: the job itself then fails cleanly with nothing charged. */
  affords(model: string, units: number) {
    const need = CREDITS[model]?.(units) ?? Infinity;
    return this.credits == null || this.credits >= need;
  }
  async generate(model: string, kind: MediaKind, prompt: string, units: number, onProgress: (p: number) => void, signal: AbortSignal) {
    const created = (await this.call("/jobs/createTask", { method: "POST", body: JSON.stringify(kieTask(model, prompt, units)) })) as { taskId?: string };
    if (!created?.taskId) throw new Error("The media host did not start the job. Nothing was charged.");
    const end = Date.now() + this.deadlineMs;
    let tick = 0;
    while (Date.now() < end) {
      if (signal.aborted) throw new Error("aborted");
      await new Promise((r) => setTimeout(r, this.pollMs));
      onProgress(Math.min(95, 10 + tick++ * 5));
      const d = (await this.call(`/jobs/recordInfo?taskId=${encodeURIComponent(created.taskId)}`)) as { state?: string; resultJson?: string; failMsg?: string };
      if (d?.state === "fail") throw new Error(`The media host could not make this${d.failMsg ? `: ${d.failMsg}` : ""}. Nothing was charged.`);
      if (d?.state !== "success") continue;
      const url = kieResultUrl(d.resultJson);
      if (!url) throw new Error("The media host finished without a file. Nothing was charged.");
      const f = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!f.ok) throw new Error(`The finished file could not be downloaded (${f.status}). Nothing was charged.`);
      const fallback = kind === "image" ? "image/png" : kind === "video" ? "video/mp4" : "audio/mpeg";
      const mime = f.headers.get("content-type")?.split(";")[0] || fallback;
      void this.refreshBalance();
      return { file: Buffer.from(await f.arrayBuffer()), mime: mime === "application/octet-stream" ? fallback : mime };
    }
    throw new Error("The media host took too long. Nothing was charged.");
  }
}

const MAGIC_HOUR = "https://api.magichour.ai/v1";
/** Credits per second at 480p (docs.magichour.ai pricing table); used only for the balance guard. */
const MH_CREDITS_PER_SEC: Record<string, number> = { "ltx-2.5": 24, "wan-2.2": 24, "minimax-h3": 24 };

/** Magic Hour text-to-video: create a video project, poll it, download the file once. 480p, which the free plan allows. */
export function magicHourBody(model: string, prompt: string, seconds: number) {
  if (!(model in MH_CREDITS_PER_SEC)) throw new Error(`No Magic Hour video request is set up for ${model}`);
  return { model, end_seconds: Math.max(model === "wan-2.2" ? 3 : 1, Math.min(model === "ltx-2.5" ? 60 : 10, Math.round(seconds))), resolution: "480p", aspect_ratio: "16:9", style: { prompt: prompt.slice(0, 4000) } };
}

export class MagicHourMedia implements MediaAdapter {
  readonly name = "magichour";
  private credits: number | null = null;
  constructor(private apiKey: string, private pollMs = 4000, private deadlineMs = 12 * 60_000) {}
  configured() { return !!this.apiKey; }

  private async call(path: string, init?: RequestInit) {
    const r = await fetch(MAGIC_HOUR + path, { ...init, headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000) })
      .catch(() => { throw Object.assign(new Error("The media host could not be reached. Nothing was charged."), { retryable: true }); });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown> & { message?: string };
    if (r.status === 402) throw new Error("The media host is out of credit on our side. Nothing was charged.");
    if (r.status === 429 || r.status >= 500) throw Object.assign(new Error(`The media host is busy (${r.status}). Nothing was charged.`), { retryable: true });
    if (!r.ok) throw new Error(`The media host refused the job (${r.status}). Nothing was charged.`);
    return j;
  }
  async refreshBalance() {
    try { const d = await this.call("/account"); this.credits = typeof d.credits === "number" ? d.credits : null; } catch { this.credits = null; }
  }
  /** Unknown balance counts as enough: the job itself then fails cleanly with nothing charged. */
  affords(model: string, units: number) {
    const need = (MH_CREDITS_PER_SEC[model] ?? Infinity) * units;
    return this.credits == null || this.credits >= need;
  }
  async generate(model: string, kind: MediaKind, prompt: string, units: number, onProgress: (p: number) => void, signal: AbortSignal) {
    if (kind !== "video") throw new Error("This host only makes videos here. Nothing was charged.");
    const created = (await this.call("/text-to-video", { method: "POST", body: JSON.stringify(magicHourBody(model, prompt, units)) })) as { id?: string };
    if (!created?.id) throw new Error("The media host did not start the job. Nothing was charged.");
    onProgress(10);
    const end = Date.now() + this.deadlineMs;
    let tick = 0;
    while (Date.now() < end) {
      if (signal.aborted) throw new Error("aborted");
      await new Promise((r) => setTimeout(r, this.pollMs));
      onProgress(Math.min(95, 10 + tick++ * 4));
      const d = (await this.call(`/video-projects/${encodeURIComponent(created.id)}`)) as { status?: string; error?: { message?: string } | null; downloads?: { url?: string }[] };
      if (d.status === "error" || d.status === "canceled") throw new Error(`The media host could not make this${d.error?.message ? `: ${d.error.message}` : ""}. Nothing was charged.`);
      if (d.status !== "complete") continue;
      const url = d.downloads?.[0]?.url;
      if (!url) throw new Error("The media host finished without a file. Nothing was charged.");
      const f = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!f.ok) throw new Error(`The finished file could not be downloaded (${f.status}). Nothing was charged.`);
      const mime = f.headers.get("content-type")?.split(";")[0] || "video/mp4";
      void this.refreshBalance();
      return { file: Buffer.from(await f.arrayBuffer()), mime: mime === "application/octet-stream" ? "video/mp4" : mime };
    }
    throw new Error("The media host took too long. Nothing was charged.");
  }
}
