"use client";
// Hero background: a grid of glyph strokes (| / – \ and dots) laid along the contours of a few interfering waves.
// Each wave spreads from a source that drifts slowly; the pointer is one more source, so the strokes bend into
// rings around it, and a click sends one ripple outward. On first paint the cells fill in at random, which is the
// "opening" look. One canvas, strokes batched per colour bucket; pauses off screen, and draws a single still
// frame under prefers-reduced-motion.
import { useEffect, useRef } from "react";

type Tone = 0 | 1 | 2; // 0 fog, 1 accent, 2 red
type Src = { x: number; y: number; vx: number; vy: number; k: number; w: number; a: number; tone: Tone; reach: number };
type Ripple = { x: number; y: number; t0: number };
type Mark = { c: number; r: number; t0: number };

// ink strokes on paper, the blue accent, and red for a dropped field
const RGB: Record<Tone, string> = { 0: "17,17,17", 1: "17,17,17", 2: "180,35,24" };
const LEVELS = 5; // alpha buckets per tone
const hash = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };

export function Field({ className, introMs = 1400 }: { className?: string; introMs?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, cw = 12, ch = 18, cols = 0, rows = 0, raf = 0, visible = true;
    const born = performance.now();

    // wave sources in unit space; the pointer source sits at index 0 and is switched on by movement
    const srcs: Src[] = [
      // the pointer: tight rings that fade within a few hundred pixels
      { x: -1, y: -1, vx: 0, vy: 0, k: 0.085, w: 0.0045, a: 0, tone: 1, reach: 140 },
      // slow background swells: long wavelengths, so they read as wide contours rather than a lattice
      { x: 0.18, y: 0.78, vx: 0.000016, vy: -0.00001, k: 0.03, w: 0.0011, a: 0.75, tone: 2, reach: 520 },
      { x: 0.84, y: 0.22, vx: -0.000013, vy: 0.000015, k: 0.027, w: 0.0012, a: 0.7, tone: 1, reach: 560 },
      { x: 0.5, y: 1.05, vx: 0.00001, vy: -0.000012, k: 0.024, w: 0.0009, a: 0.55, tone: 0, reach: 640 },
    ];
    const ptr = { x: -9999, y: -9999, amp: 0, last: 0 };
    const ripples: Ripple[] = [];
    const marks: Mark[] = [];
    const sparks = Array.from({ length: 4 }, (_, i) => ({ x: Math.random(), y: Math.random(), vx: (Math.random() - 0.5) * 0.0001, vy: (Math.random() - 0.5) * 0.0001, r: 3 + (i % 3) }));
    const paths: Path2D[][] = [[], [], []];

    const size = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const r = c.getBoundingClientRect();
      w = r.width; h = r.height;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      cw = w < 700 ? 11 : 12; ch = w < 700 ? 16 : 18;
      cols = Math.ceil(w / cw); rows = Math.ceil(h / ch);
    };

    const draw = (t: number) => {
      const dt = t - born;
      const fill = still ? 1 : Math.min(1, dt / introMs); // share of cells drawn during the opening
      g.clearRect(0, 0, w, h);
      for (const tone of [0, 1, 2] as Tone[]) for (let l = 0; l < LEVELS; l++) paths[tone][l] = new Path2D();
      const dots = new Path2D();

      // pointer source: on while moving, settles to a low hum, then fades
      const idle = t - ptr.last;
      ptr.amp += ((idle < 160 ? 1.7 : idle < 2400 ? 0.9 : 0) - ptr.amp) * 0.07;
      srcs[0]!.x = ptr.x / w; srcs[0]!.y = ptr.y / h; srcs[0]!.a = ptr.amp;
      if (!still) for (let i = 1; i < srcs.length; i++) {
        const s = srcs[i]!;
        s.x += s.vx * 16; s.y += s.vy * 16;
        if (s.x < -0.1 || s.x > 1.1) s.vx *= -1;
        if (s.y < -0.1 || s.y > 1.1) s.vy *= -1;
      }
      for (let i = ripples.length - 1; i >= 0; i--) if (t - ripples[i]!.t0 > 2600) ripples.splice(i, 1);

      const S = srcs.map((s) => ({ x: s.x * w, y: s.y * h, k: s.k, ph: s.w * t, a: s.a, tone: s.tone, reach: s.reach }));
      for (let j = 0; j < rows; j++) {
        const y = j * ch + ch / 2;
        for (let i = 0; i < cols; i++) {
          if (fill < 1 && hash(i, j) > fill) continue;
          const x = i * cw + cw / 2;
          let v = 0, gx = 0, gy = 0, best = 0, tone: Tone = 0;
          for (const s of S) {
            if (s.a < 0.02) continue;
            const dx = x - s.x, dy = y - s.y;
            const d = Math.sqrt(dx * dx + dy * dy) + 1e-3;
            const fall = s.a / (1 + (d / s.reach) ** 2);
            const arg = s.k * d - s.ph;
            const sv = Math.sin(arg) * fall;
            const sg = Math.cos(arg) * fall * s.k;
            v += sv; gx += (sg * dx) / d; gy += (sg * dy) / d;
            const share = Math.abs(sv);
            if (share > best) { best = share; tone = s.tone; }
          }
          for (const r of ripples) {
            const age = t - r.t0;
            const dx = x - r.x, dy = y - r.y;
            const d = Math.sqrt(dx * dx + dy * dy) + 1e-3;
            const front = age * 0.55;
            const amp = 1.6 * Math.exp(-(((d - front) / 34) ** 2)) * (1 - age / 2600);
            if (amp < 0.02) continue;
            v += amp; gx += (amp * dx) / d; gy += (amp * dy) / d;
            if (amp > best) { best = amp; tone = 1; }
          }
          const m = Math.min(1, Math.abs(v) / 1.15);
          if (m < 0.52) { if ((i + j) % 2 === 0) dots.rect(x - 0.5, y - 0.5, 1, 1); continue; }
          // stroke along the contour (perpendicular to the gradient), snapped to the four glyph angles
          const ang = Math.atan2(gy, gx) + Math.PI / 2;
          const q = ((Math.round(ang / (Math.PI / 4)) % 4) + 4) % 4;
          const len = 2.5 + 4 * m;
          const [ux, uy] = q === 0 ? [1, 0] : q === 1 ? [0.7, 0.7] : q === 2 ? [0, 1] : [-0.7, 0.7];
          const toneHere: Tone = m > 0.72 ? tone : 0;
          const lvl = Math.min(LEVELS - 1, Math.floor(((m - 0.52) / 0.48) * LEVELS));
          const p = paths[toneHere][lvl]!;
          p.moveTo(x - ux * len, y - uy * len * 1.3);
          p.lineTo(x + ux * len, y + uy * len * 1.3);
        }
      }
      g.fillStyle = `rgba(${RGB[0]},.16)`;
      g.fill(dots);
      g.lineWidth = 1;
      for (const tone of [0, 1, 2] as Tone[]) for (let l = 0; l < LEVELS; l++) {
        const a = tone === 0 ? 0.06 + l * 0.04 : 0.18 + l * 0.09;
        g.strokeStyle = `rgba(${RGB[tone]},${a})`;
        g.stroke(paths[tone][l]!);
      }

      // short-lived × marks: a dropped field, somewhere in the stream
      if (!still && fill >= 1 && marks.length < 3 && Math.random() < 0.012) marks.push({ c: Math.floor(Math.random() * cols), r: Math.floor(Math.random() * rows), t0: t });
      g.lineWidth = 1.4;
      for (let k = marks.length - 1; k >= 0; k--) {
        const mk = marks[k]!;
        const age = (t - mk.t0) / 1800;
        if (age >= 1) { marks.splice(k, 1); continue; }
        const x = mk.c * cw + cw / 2, y = mk.r * ch + ch / 2, s = 5;
        g.strokeStyle = `rgba(${RGB[2]},${Math.sin(age * Math.PI) * 0.9})`;
        g.beginPath(); g.moveTo(x - s, y - s); g.lineTo(x + s, y + s); g.moveTo(x + s, y - s); g.lineTo(x - s, y + s); g.stroke();
      }

      for (const s of sparks) {
        if (!still) { s.x = (s.x + s.vx + 1) % 1; s.y = (s.y + s.vy + 1) % 1; }
        const x = s.x * w, y = s.y * h;
        const grd = g.createRadialGradient(x, y, 0, x, y, s.r * 5);
        grd.addColorStop(0, `rgba(${RGB[1]},${0.55 * fill})`); grd.addColorStop(0.25, `rgba(${RGB[1]},${0.18 * fill})`); grd.addColorStop(1, `rgba(${RGB[1]},0)`);
        g.fillStyle = grd;
        g.beginPath(); g.arc(x, y, s.r * 5, 0, Math.PI * 2); g.fill();
      }
    };

    const loop = (t: number) => { raf = 0; if (!visible) return; draw(t); if (!still) raf = requestAnimationFrame(loop); };
    const kick = () => { if (!raf && !still) raf = requestAnimationFrame(loop); };

    size(); draw(still ? 4000 : born);
    const ro = new ResizeObserver(() => { size(); draw(performance.now()); });
    ro.observe(c);
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) kick(); });
    io.observe(c);
    const local = (e: PointerEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, inside: e.clientY >= r.top && e.clientY <= r.bottom }; };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const p = local(e);
      if (!p.inside) return;
      ptr.x = p.x; ptr.y = p.y; ptr.last = performance.now();
    };
    const down = (e: PointerEvent) => {
      const p = local(e);
      if (!p.inside || still) return;
      if ((e.target as Element | null)?.closest("input, textarea, select, button, a")) return;
      ripples.push({ x: p.x, y: p.y, t0: performance.now() });
      if (ripples.length > 4) ripples.shift();
    };
    addEventListener("pointermove", move, { passive: true });
    addEventListener("pointerdown", down, { passive: true });
    kick();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener("pointermove", move); removeEventListener("pointerdown", down); };
  }, [introMs]);
  return <canvas ref={ref} className={className} aria-hidden />;
}
