// Renders the Hollow X videos to ../videos as H.264 MP4 (1080p, 30 fps).
//   node render.mjs                     all four
//   node render.mjs v3-launch-ca --ca 0x...   one, with the real CA
// Uses the installed Chrome, so Remotion doesn't download its own browser.
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const caAt = args.indexOf("--ca");
const ca = caAt >= 0 ? args[caAt + 1] : "";
const ids = args.filter((a, i) => !a.startsWith("--") && !(caAt >= 0 && i === caAt + 1));
const ALL = ["v1-what-leaves", "v2-chat", "v3-launch-ca", "v4-sealed"];
const pick = ids.length ? ids : ALL;
const browserExecutable = "C:/Program Files/Google/Chrome/Application/chrome.exe";

const serveUrl = await bundle({ entryPoint: join(HERE, "src", "index.ts") });
for (const id of pick) {
  const inputProps = id === "v3-launch-ca" ? { ca } : {};
  const composition = await selectComposition({ serveUrl, id, inputProps, browserExecutable });
  const out = join(HERE, "..", "videos", `${id}.mp4`);
  let last = -1;
  await renderMedia({ composition, serveUrl, codec: "h264", crf: 16, pixelFormat: "yuv420p", outputLocation: out, inputProps, browserExecutable, concurrency: 4,
    onProgress: ({ progress }) => { const p = Math.floor(progress * 10); if (p !== last) { last = p; process.stdout.write(`\r${id} ${p * 10}%`); } } });
  console.log(`\nrendered ${out}`);
}
