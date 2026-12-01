// Canvas scenes for /v2. Plain 2D canvas, no libraries. Each scene owns its loop and stops when it scrolls out
// of view; the scroll position comes in through a mutable { p } the page updates.
export type Prog = { p: number };
const ORANGE = [255, 90, 31] as const;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
export const reduced = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Sizes a canvas to its box at the screen's pixel density; returns the 2D context already scaled to CSS pixels. */
function fit(cv: HTMLCanvasElement) {
  const r = cv.getBoundingClientRect();
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
  if (cv.width !== w * dpr || cv.height !== h * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
  const g = cv.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

/** Runs draw() every frame while the canvas is on screen. Returns a stop function. */
function loop(cv: HTMLCanvasElement, draw: (t: number) => void) {
  let raf = 0, on = false;
  const tick = (t: number) => { draw(t / 1000); raf = on ? requestAnimationFrame(tick) : 0; };
  if (reduced()) { requestAnimationFrame(() => draw(0)); const ro = new ResizeObserver(() => draw(0)); ro.observe(cv); return () => ro.disconnect(); }
  const io = new IntersectionObserver(([e]) => { on = e.isIntersecting; if (on && !raf) raf = requestAnimationFrame(tick); }, { rootMargin: "100px" });
  io.observe(cv);
  return () => { on = false; cancelAnimationFrame(raf); io.disconnect(); };
}

/** The mark as a grid of 0..1 coverage values, sampled once from its PNG. */
export type Mask = { n: number; a: Float32Array };
export async function loadMask(src: string, n = 44): Promise<Mask> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const g = c.getContext("2d")!;
  g.drawImage(img, 0, 0, n, n);
  const d = g.getImageData(0, 0, n, n).data;
  const a = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) a[i] = d[i * 4 + 3] / 255;
  return { n, a };
}

/**
 * The portal: a dark field of dots, the mark drawn in brighter dots with a beam of light falling into it, and a
 * tunnel of dotted frames that rushes toward the camera.
 * mode "in" (hero): zoom into the mark, then the tunnel. mode "out" (ending): tunnel recedes, the mark settles.
 */
export function portal(cv: HTMLCanvasElement, prog: Prog, mask: Mask | null, mode: "in" | "out") {
  return loop(cv, (time) => {
    const { g, w, h } = fit(cv);
    const p = prog.p;
    const zoom = mode === "in" ? ease(p / 0.3) : 0;
    const tun = mode === "in" ? clamp((p - 0.16) / 0.84) : 1 - ease(p / 0.65);
    const cx = w / 2, cy = h * (mode === "in" ? 0.33 : 0.3);
    g.fillStyle = "#050607";
    g.fillRect(0, 0, w, h);

    // the field: faint dots, warmer under the beam
    const S = 9;
    const markVis = 1 - clamp(tun * 1.6);
    for (let y = S / 2; y < h; y += S) {
      for (let x = S / 2; x < w; x += S) {
        const dx = Math.abs(x - cx);
        const beam = Math.exp(-dx / 26) * clamp(1 - y / (cy + 40)) * markVis;
        const halo = Math.exp(-Math.hypot(x - cx, (y - cy) * 1.3) / 230) * markVis;
        const a = 0.05 + beam * 0.7 + halo * 0.12;
        g.fillStyle = beam > 0.08 ? `rgba(255,${120 + beam * 120},${60 + beam * 160},${a})` : `rgba(140,190,200,${a})`;
        g.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
      }
    }

    // the mark in dots, growing as the camera pushes into it
    if (mask && markVis > 0) {
      const size = Math.min(w, h) * 0.3 * (1 + zoom * zoom * 7);
      const cell = size / mask.n;
      const x0 = cx - size / 2, y0 = cy - size / 2;
      const flick = 0.92 + 0.08 * Math.sin(time * 9);
      for (let j = 0; j < mask.n; j++) {
        for (let i = 0; i < mask.n; i++) {
          const v = mask.a[j * mask.n + i];
          const x = x0 + (i + 0.5) * cell, y = y0 + (j + 0.5) * cell;
          if (x < -cell || x > w + cell || y < -cell || y > h + cell) continue;
          const lit = Math.exp(-Math.abs(x - cx) / (cell * 3)) * clamp(1 - (y - y0) / size) * flick;
          const a = (v > 0.4 ? 0.85 : 0.13) * markVis * (1 - zoom * 0.85);
          g.fillStyle = lit > 0.25 && v > 0.4 ? `rgba(255,${150 + lit * 90},${90 + lit * 120},${a})` : `rgba(230,236,238,${a * 0.8})`;
          // dots stay small while the mark grows, so the zoom reads as flying through it, not as giant pixels
          const r = Math.min(3.2, Math.max(1, cell * (v > 0.4 ? 0.36 : 0.22)));
          g.fillRect(x - r, y - r, r * 2, r * 2);
        }
      }
      // the beam itself
      const top = Math.max(0, y0);
      const bw = 3 + zoom * 30;
      const grad = g.createLinearGradient(0, 0, 0, top + 10);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.55, `rgba(255,140,80,${0.55 * markVis})`);
      grad.addColorStop(1, `rgba(255,245,230,${0.95 * markVis})`);
      g.save();
      g.shadowColor = "rgba(255,90,31,.9)";
      g.shadowBlur = 24;
      g.fillStyle = grad;
      g.fillRect(cx - bw / 2, 0, bw, top + 10);
      g.restore();
    }

    // the tunnel: dotted frames at increasing depth, moving toward the camera as `tun` grows
    if (tun > 0) {
      const K = 26, travel = 9;
      const ar = w / h;
      for (let k = K; k >= 0; k--) {
        const z = 0.35 + k * 0.42 - tun * travel * 0.42 + (mode === "out" ? 0 : 0);
        if (z <= 0.3) continue;
        const s = 1 / z;
        const hw = w * 0.47 * s, hh = (h * 0.47) * s * Math.min(1, 1.25 / ar + 0.35);
        const fog = clamp(1 - z / (K * 0.42)) * clamp(tun * 3);
        const step = Math.max(4, 11 * s);
        const near = clamp(1.3 - z);
        g.fillStyle = `rgba(${ORANGE[0]},${110 + near * 100},${60 + near * 120},${0.12 + fog * 0.75})`;
        const r = Math.max(0.6, 1.4 * s);
        for (let x = -hw; x <= hw; x += step) { g.fillRect(cx + x - r, h / 2 - hh - r, r * 2, r * 2); g.fillRect(cx + x - r, h / 2 + hh - r, r * 2, r * 2); }
        for (let y = -hh; y <= hh; y += step) { g.fillRect(cx - hw - r, h / 2 + y - r, r * 2, r * 2); g.fillRect(cx + hw - r, h / 2 + y - r, r * 2, r * 2); }
      }
      // the glowing rim of the nearest frame
      const rim = clamp(tun * 2.2);
      g.save();
      g.strokeStyle = `rgba(255,140,90,${0.9 * rim})`;
      g.shadowColor = "rgba(255,90,31,1)";
      g.shadowBlur = 28;
      g.lineWidth = 2;
      const m = 26 + (1 - rim) * 60;
      g.beginPath();
      g.roundRect(m, m, w - m * 2, h - m * 2, 22);
      g.stroke();
      g.restore();
      // a point of light at the far end
      const core = g.createRadialGradient(cx, h / 2, 0, cx, h / 2, 60 + tun * 120);
      core.addColorStop(0, `rgba(210,250,255,${0.9 * tun})`);
      core.addColorStop(1, "rgba(120,210,220,0)");
      g.fillStyle = core;
      g.fillRect(0, 0, w, h);
    }

  });
}

/** A halftone landscape of dots that rolls like a slow wave, a few of them orange. */
export function halftone(cv: HTMLCanvasElement) {
  return loop(cv, (t) => {
    const { g, w, h } = fit(cv);
    g.clearRect(0, 0, w, h);
    const S = 9;
    for (let x = S / 2; x < w; x += S) {
      const crest = h * (0.18 + 0.16 * Math.sin(x * 0.006 + t * 0.4) + 0.08 * Math.sin(x * 0.017 - t * 0.7) + 0.05 * Math.sin(x * 0.041 + t));
      for (let y = S / 2; y < h; y += S) {
        const d = crest - y;
        if (d < -S * 6) continue;
        const v = clamp(d / (h * 0.35) + 0.15);
        const r = 0.6 + v * 3.6;
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const orange = d < 0 && d > -S * 4 && hash - Math.floor(hash) > 0.82;
        g.fillStyle = orange ? "rgba(255,90,31,.85)" : `rgba(13,16,18,${0.25 + v * 0.75})`;
        g.fillRect(x - r / 2, y - r / 2, r, r);
      }
    }
  });
}

/** A small dot-matrix glyph: a 13x13 bitmap whose lit cells shimmer in a sweep. */
const GLYPHS: Record<string, string[]> = {
  lock: ["....#####....", "...##...##...", "...#.....#...", "...#.....#...", "..#########..", "..#########..", "..####.####..", "..###...###..", "..####.####..", "..#####.###..", "..#########..", "..#########..", "............."],
  arrow: [".............", "......#......", ".....###.....", "....#####....", "...###.###...", "..###.#.###..", "......#......", "......#......", "......#......", "......#......", "......#......", "......#......", "............."],
  receipt: ["..#########..", "..#.......#..", "..#.#####.#..", "..#.......#..", "..#.####..#..", "..#.......#..", "..#.#####.#..", "..#.......#..", "..#.###.#.#..", "..#.......#..", "..#.#.#.#.#..", "..##.#.#.##..", "............."],
  chat: [".............", ".###########.", "#...........#", "#.##.###.##.#", "#...........#", "#.#####.###.#", "#...........#", ".####.######.", "....#.#......", "....##.......", "....#........", ".............", "............."],
  eye: [".............", ".............", "....#####....", "..##.....##..", ".#...###...#.", "#...#####...#", "#...#####...#", ".#...###...#.", "..##.....##..", "....#####....", ".............", "#...........#", "............."],
};
export function glyph(cv: HTMLCanvasElement, name: keyof typeof GLYPHS) {
  const rows = GLYPHS[name];
  return loop(cv, (t) => {
    const { g, w, h } = fit(cv);
    g.clearRect(0, 0, w, h);
    const n = 13, c = Math.min(w, h) / n;
    const ox = (w - c * n) / 2, oy = (h - c * n) / 2;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const on = rows[j][i] === "#";
      const sweep = 0.5 + 0.5 * Math.sin(t * 2.2 - (i + j) * 0.45);
      g.fillStyle = on ? `rgba(255,90,31,${0.55 + sweep * 0.45})` : "rgba(13,16,18,.08)";
      const r = c * (on ? 0.34 + sweep * 0.08 : 0.16);
      g.fillRect(ox + (i + 0.5) * c - r, oy + (j + 0.5) * c - r, r * 2, r * 2);
    }
  });
}
export type GlyphName = keyof typeof GLYPHS;

/**
 * The halftone edge between a dark and a light section: dots that fill the top solid and thin out along a rolling
 * crest, a few orange ones riding it. flip draws it upside down (light into dark).
 */
export function edge(cv: HTMLCanvasElement, flip = false) {
  return loop(cv, (t) => {
    const { g, w, h } = fit(cv);
    g.clearRect(0, 0, w, h);
    const S = 8;
    for (let x = S / 2; x < w; x += S) {
      const crest = h * (0.5 + 0.13 * Math.sin(x * 0.005 + t * 0.35) + 0.07 * Math.sin(x * 0.019 - t * 0.6) + 0.04 * Math.sin(x * 0.047 + t * 0.9));
      for (let y = S / 2; y < h; y += S) {
        const d = crest - y; // >0 above the crest
        if (d < -S * 3) continue;
        const v = clamp(d / (h * 0.42) + 0.08);
        const r = S * (0.12 + v * 0.62);
        const hash = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const orange = d < S * 2 && d > -S * 3 && hash - Math.floor(hash) > 0.8;
        g.fillStyle = orange ? "rgba(255,90,31,.9)" : "#050607";
        const yy = flip ? h - y : y;
        g.fillRect(x - r, yy - r, r * 2, r * 2);
      }
    }
  });
}

// 5x7 digits for the LED screens
const FONT: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"], "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"], "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"], "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"], "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"], "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"], "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
};
export type LedContent = { text: string } | { glyph: GlyphName };

/**
 * An LED panel: a field of dim dots with the content lit in orange (or grey), glowing, and a scan line sweeping down.
 * get() is read every frame, so the content can change (a counter, a switching picture) without restarting.
 */
export function led(cv: HTMLCanvasElement, get: () => { c: LedContent; tone: "orange" | "grey" }) {
  return loop(cv, (t) => {
    const { g, w, h } = fit(cv);
    const { c, tone } = get();
    g.fillStyle = "#08090a";
    g.fillRect(0, 0, w, h);
    // the bitmap to light, as rows of 0/1
    let rows: string[];
    if ("text" in c) {
      rows = Array.from({ length: 7 }, (_, j) => [...c.text].map((ch) => (FONT[ch] ?? FONT["0"])[j]).join("0"));
    } else rows = GLYPHS[c.glyph].map((r) => r.replace(/#/g, "1").replace(/\./g, "0"));
    const bw = rows[0].length, bh = rows.length;
    // a fine dot pitch; each pixel of the bitmap becomes a k x k block of dots
    const S = Math.max(3, Math.min(w, h) / 46);
    const k = Math.max(1, Math.floor(Math.min((w * 0.8) / (bw * S), (h * 0.74) / (bh * S))));
    const cols = Math.floor(w / S), lines = Math.floor(h / S);
    const ox = Math.floor((cols - bw * k) / 2), oy = Math.floor((lines - bh * k) / 2);
    const scan = ((t * 0.35) % 1.3) * h;
    const lit = tone === "orange" ? [255, 110, 50] : [190, 196, 200];
    for (let j = 0; j < lines; j++) {
      for (let i = 0; i < cols; i++) {
        const bi = Math.floor((i - ox) / k), bj = Math.floor((j - oy) / k);
        const on = i >= ox && j >= oy && bi < bw && bj < bh && rows[bj][bi] === "1";
        const y = j * S + S / 2, x = i * S + S / 2;
        const near = Math.max(0, 1 - Math.abs(y - scan) / (S * 3));
        if (on) {
          g.fillStyle = `rgba(${lit[0]},${lit[1]},${lit[2]},${0.82 + near * 0.18})`;
          g.shadowColor = tone === "orange" ? "rgba(255,90,31,.9)" : "rgba(200,210,215,.6)";
          g.shadowBlur = S * 1.2;
          g.fillRect(x - S * 0.34, y - S * 0.34, S * 0.68, S * 0.68);
          g.shadowBlur = 0;
        } else {
          g.fillStyle = `rgba(255,255,255,${0.045 + near * 0.12})`;
          g.fillRect(x - S * 0.22, y - S * 0.22, S * 0.44, S * 0.44);
        }
      }
    }
  });
}
