// Renders the 30 runhollow.xyz posts: stills to ../hollow/images (PNG), videos to ../hollow/videos (H.264 MP4, 1080p30).
//   node render-hollow.mjs            all 30
//   node render-hollow.mjs B02 A04    some
// Run `node fetch-hollow.mjs` first so the numbers are today's. Uses the installed Chrome.
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "hollow");
const STILLS = ["B01", "B03", "B05", "B07", "B09", "B11", "B13", "B15", "A02", "A04", "A06", "A08", "A10", "A12", "A14"];
const VIDEOS = ["B02", "B04", "B06", "B08", "B10", "B12", "B14", "A01", "A03", "A05", "A07", "A09", "A11", "A13", "A15"];
const want = process.argv.slice(2);
const pick = (l) => (want.length ? l.filter((x) => want.includes(x)) : l);
const browserExecutable = "C:/Program Files/Google/Chrome/Application/chrome.exe";
mkdirSync(join(OUT, "images"), { recursive: true }); mkdirSync(join(OUT, "videos"), { recursive: true });

const serveUrl = await bundle({ entryPoint: join(HERE, "src", "index.ts") });
for (const id of pick(STILLS)) {
  const composition = await selectComposition({ serveUrl, id: `h-${id}`, browserExecutable });
  await renderStill({ composition, serveUrl, output: join(OUT, "images", `${id}.png`), browserExecutable });
  console.log(`still ${id}`);
}
for (const id of pick(VIDEOS)) {
  const composition = await selectComposition({ serveUrl, id: `h-${id}`, browserExecutable });
  await renderMedia({ composition, serveUrl, codec: "h264", crf: 18, pixelFormat: "yuv420p", outputLocation: join(OUT, "videos", `${id}.mp4`), browserExecutable, concurrency: 4 });
  console.log(`video ${id}`);
}
