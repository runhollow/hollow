// Screenshot the live hero field (canvas + vignette) of localhost:3000 with every other hero element hidden.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM);
const { chromium } = require("playwright");
const [out, size = "1200", hh] = process.argv.slice(2);
const s = Number(size);
const b = await chromium.launch({ channel: process.env.PW_CHANNEL || "chrome" });
const p = await b.newPage({ viewport: { width: s, height: Number(hh || s) }, deviceScaleFactor: 1 });
await p.addInitScript(() => sessionStorage.setItem("sc-intro-seen", "1"));
await p.goto("http://localhost:3000/", { waitUntil: "networkidle" });
await p.waitForTimeout(4500);
await p.addStyleTag({ content: `
  .sc-hero > :not(.sc-hero-field), .sc-nav, header, nav, [class*="nextjs"], nextjs-portal { visibility: hidden !important; }
  .sc-hero-field { visibility: visible !important; }
  .sc-hero { position: fixed !important; inset: 0 !important; min-height: 0 !important; z-index: 99 !important; background: var(--bg) !important; }
` });
await p.waitForTimeout(800);
await p.locator(".sc-hero").screenshot({ path: out });
await b.close();
console.log("saved", out);
