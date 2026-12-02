// Renders the black-look launch videos to ../hollow/launch/videos (H.264 MP4, 1080p30) and a still of each.
//   node render-black.mjs            all three
//   node render-black.mjs k-ca       one
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "..", "hollow", "launch", "videos");
const IDS = ["k-ca", "k-soon", "k-leaves"];
const want = process.argv.slice(2);
const browserExecutable = "C:/Program Files/Google/Chrome/Application/chrome.exe";
mkdirSync(OUT, { recursive: true });
const serveUrl = await bundle({ entryPoint: join(HERE, "src", "index.ts") });
for (const id of IDS.filter((x) => !want.length || want.includes(x))) {
  const composition = await selectComposition({ serveUrl, id, browserExecutable });
  for (const fr of [Math.round(composition.durationInFrames * 0.45), composition.durationInFrames - 30])
    await renderStill({ composition, serveUrl, frame: fr, output: join(HERE, "..", "hollow", "launch", "videos", `${id}-f${fr}.png`), browserExecutable });
  await renderMedia({ composition, serveUrl, codec: "h264", crf: 18, pixelFormat: "yuv420p", outputLocation: join(OUT, `${id}.mp4`), browserExecutable, concurrency: 4 });
  console.log(`video ${id}`);
}
