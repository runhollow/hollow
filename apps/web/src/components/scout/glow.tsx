"use client";
// The hero's backdrop: a dark grid where pulses of light run along the lines, turning only at grid corners, into the
// Hollow mark at the centre (requests from everywhere going through one gateway). Cells they pass light up and fade;
// each arrival flashes the mark and sends a square ring out from it. The pointer carries a soft light that wakes the
// cells under it, and a click (or tap) on the background sends pulses from that spot. Canvas 2D, paused off screen
// and in background tabs, one still frame under reduced motion.
import { useEffect, useRef, type RefObject } from "react";

type Pt = { x: number; y: number };
type Pulse = { trail: Pt[]; from: Pt; to: Pt; t: number; speed: number };

export function GlowGrid({ target, className }: { target: RefObject<HTMLElement | null>; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current, ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, C = 48, ox = 0, oy = 0, cols = 0, rows = 0;
    let goal: Pt = { x: 0, y: 0 }; // the mark, in grid units
    let raf = 0, last = 0, spawnIn = 0, lastHit = 0, on = true;
    const lit = new Map<number, number>(); // cell key -> brightness 0..1
    const pulses: Pulse[] = [];
    const rings: number[] = []; // age in seconds
    // the pointer over the hero: a soft light that wakes the cells under it; a click sends a pulse from there
    const ptr = { x: 0, y: 0, a: 0, on: false, cell: -1, moved: 0 };

    const key = (cx: number, cy: number) => cy * 4096 + cx;
    const light = (cx: number, cy: number, a: number) => { if (cx >= -1 && cy >= -1 && cx <= cols && cy <= rows) lit.set(key(cx, cy), Math.max(a, lit.get(key(cx, cy)) ?? 0)); };
    const px = (p: Pt) => ({ x: ox + p.x * C, y: oy + p.y * C });

    const measure = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, devicePixelRatio || 1);
      W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      C = W < 640 ? 36 : 48;
      // put a grid corner exactly under the mark's centre, so every pulse ends on it
      const t = target.current?.getBoundingClientRect();
      const tx = t ? t.left + t.width / 2 - r.left : W / 2, ty = t ? t.top + t.height / 2 - r.top : H / 3;
      ox = ((tx % C) + C) % C; oy = ((ty % C) + C) % C;
      cols = Math.ceil((W - ox) / C); rows = Math.ceil((H - oy) / C);
      goal = { x: Math.round((tx - ox) / C), y: Math.round((ty - oy) / C) };
    };

    const launch = (p: Pt, speed: number) => { if (p.x !== goal.x || p.y !== goal.y) pulses.push({ trail: [p], from: p, to: step(p), t: 0, speed }); };
    const nearest = (x: number, y: number): Pt => ({ x: Math.round((x - ox) / C), y: Math.round((y - oy) / C) });

    const spawn = () => {
      // start on the frame's edge, at least a few cells from the mark
      for (let i = 0; i < 8; i++) {
        const side = Math.floor(Math.random() * 4);
        const p = side === 0 ? { x: 0, y: rnd(rows) } : side === 1 ? { x: cols, y: rnd(rows) } : side === 2 ? { x: rnd(cols), y: 0 } : { x: rnd(cols), y: rows };
        if (Math.abs(p.x - goal.x) + Math.abs(p.y - goal.y) < 6) continue;
        launch(p, 5 + Math.random() * 4);
        return;
      }
    };
    // one grid step toward the mark: the longer axis more often, so paths wander a little but always arrive
    const step = (p: Pt): Pt => {
      const dx = goal.x - p.x, dy = goal.y - p.y;
      if (!dx && !dy) return p;
      const alongX = Math.random() < Math.abs(dx) / (Math.abs(dx) + Math.abs(dy));
      return alongX ? { x: p.x + Math.sign(dx), y: p.y } : { x: p.x, y: p.y + Math.sign(dy) };
    };
    const hit = () => {
      rings.push(0);
      for (const [a, b] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) light(goal.x + a!, goal.y + b!, 1);
      const el = target.current, now = performance.now();
      if (el && now - lastHit > 240 && el.animate) {
        lastHit = now;
        el.animate([{ boxShadow: "0 0 0 1px #fff, 0 0 46px 8px rgba(255,255,255,.42)" }, { boxShadow: "0 0 0 1px rgba(255,255,255,.28), 0 0 0 0 rgba(255,255,255,0)" }], { duration: 760, easing: "cubic-bezier(.16,1,.3,1)" });
      }
    };

    const update = (dt: number) => {
      if ((spawnIn -= dt) <= 0 && pulses.length < (W < 640 ? 7 : 14)) { spawn(); spawnIn = 0.18 + Math.random() * 0.35; }
      for (let i = pulses.length - 1; i >= 0; i--) {
        const p = pulses[i]!;
        p.t += dt * p.speed;
        while (p.t >= 1) {
          p.t -= 1;
          p.trail.push(p.to);
          if (p.trail.length > 7) p.trail.shift();
          // light the cell the pulse just ran past, on a random side of the line
          light(p.to.x - (Math.random() < 0.5 ? 1 : 0), p.to.y - (Math.random() < 0.5 ? 1 : 0), 0.7);
          if (p.to.x === goal.x && p.to.y === goal.y) { hit(); pulses.splice(i, 1); break; }
          p.from = p.to; p.to = step(p.to);
        }
      }
      if (Math.random() < dt * 3) light(rnd(cols), rnd(rows), 0.35 + Math.random() * 0.3); // a slow twinkle
      ptr.a += ((ptr.on ? 1 : 0) - ptr.a) * Math.min(1, dt * 6);
      if (ptr.on) {
        // keep the cell under the pointer lit, its neighbours a little
        const cx = Math.floor((ptr.x - ox) / C), cy = Math.floor((ptr.y - oy) / C);
        light(cx, cy, 0.95);
        if (cx * 4096 + cy !== ptr.cell) {
          ptr.cell = cx * 4096 + cy;
          for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Math.random() < 0.5) light(cx + a!, cy + b!, 0.45);
          // moving across cells now and then sends a pulse from under the pointer
          if (++ptr.moved % 5 === 0 && pulses.length < 22) launch(nearest(ptr.x, ptr.y), 8);
        }
      }
      const fade = Math.pow(0.22, dt); // a lit cell loses ~78% of its light a second
      for (const [k, a] of lit) { const n = a * fade; if (n < 0.02) lit.delete(k); else lit.set(k, n); }
      for (let i = rings.length - 1; i >= 0; i--) if ((rings[i]! += dt) > 1.4) rings.splice(i, 1);
    };

    const draw = () => {
      ctx.clearRect(0, 0, W, H);
      // the grid
      ctx.beginPath();
      for (let x = ox; x <= W; x += C) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
      for (let y = oy; y <= H; y += C) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
      ctx.strokeStyle = "rgba(255,255,255,.06)"; ctx.lineWidth = 1; ctx.stroke();
      // grid corners, a dot each, brighter near the mark
      const g = px(goal);
      for (let x = ox; x <= W; x += C) for (let y = oy; y <= H; y += C) {
        const d = Math.hypot(x - g.x, y - g.y), dp = Math.hypot(x - ptr.x, y - ptr.y);
        const near = ptr.a * Math.max(0, 1 - dp / (C * 3.5));
        ctx.fillStyle = `rgba(255,255,255,${0.05 + 0.25 * Math.max(0, 1 - d / 520) + 0.7 * near})`;
        const s = 2 + near * 2;
        ctx.fillRect(x - s / 2 + 0.5, y - s / 2 + 0.5, s, s);
      }
      // lit cells
      for (const [k, a] of lit) {
        const cx = k % 4096, cy = Math.floor(k / 4096), x = ox + cx * C, y = oy + cy * C;
        ctx.fillStyle = `rgba(255,255,255,${a * 0.085})`; ctx.fillRect(x + 1, y + 1, C - 1, C - 1);
        ctx.strokeStyle = `rgba(255,255,255,${a * 0.38})`; ctx.strokeRect(x + 1.5, y + 1.5, C - 2, C - 2);
      }
      // the pointer's light, and the grid lines it touches drawn brighter
      if (ptr.a > 0.01) {
        const R = C * 3.5;
        const pg = ctx.createRadialGradient(ptr.x, ptr.y, 0, ptr.x, ptr.y, R);
        pg.addColorStop(0, `rgba(255,255,255,${0.1 * ptr.a})`); pg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = pg; ctx.fillRect(ptr.x - R, ptr.y - R, R * 2, R * 2);
        ctx.save();
        ctx.beginPath(); ctx.arc(ptr.x, ptr.y, R, 0, Math.PI * 2); ctx.clip();
        ctx.beginPath();
        for (let x = ox; x <= W; x += C) if (Math.abs(x - ptr.x) < R) { ctx.moveTo(x + 0.5, ptr.y - R); ctx.lineTo(x + 0.5, ptr.y + R); }
        for (let y = oy; y <= H; y += C) if (Math.abs(y - ptr.y) < R) { ctx.moveTo(ptr.x - R, y + 0.5); ctx.lineTo(ptr.x + R, y + 0.5); }
        const lg = ctx.createRadialGradient(ptr.x, ptr.y, 0, ptr.x, ptr.y, R);
        lg.addColorStop(0, `rgba(255,255,255,${0.35 * ptr.a})`); lg.addColorStop(1, "rgba(255,255,255,0)");
        ctx.strokeStyle = lg; ctx.lineWidth = 1; ctx.stroke();
        ctx.restore();
      }
      // glow around the mark
      const rg = ctx.createRadialGradient(g.x, g.y, 0, g.x, g.y, C * 5);
      rg.addColorStop(0, "rgba(255,255,255,.16)"); rg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = rg; ctx.fillRect(g.x - C * 5, g.y - C * 5, C * 10, C * 10);
      // square rings going out from the mark
      for (const age of rings) {
        const r = 30 + age * C * 6, a = Math.max(0, 1 - age / 1.4);
        ctx.strokeStyle = `rgba(255,255,255,${a * 0.5})`; ctx.lineWidth = 1;
        ctx.strokeRect(g.x - r + 0.5, g.y - r + 0.5, r * 2, r * 2);
      }
      // pulses: a fading tail along the lines, a bright square head
      ctx.globalCompositeOperation = "lighter";
      for (const p of pulses) {
        const head = { x: p.from.x + (p.to.x - p.from.x) * p.t, y: p.from.y + (p.to.y - p.from.y) * p.t };
        const pts = [...p.trail, head].map(px);
        for (let i = 1; i < pts.length; i++) {
          ctx.strokeStyle = `rgba(255,255,255,${(i / pts.length) * 0.85})`; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(pts[i - 1]!.x + 0.5, pts[i - 1]!.y + 0.5); ctx.lineTo(pts[i]!.x + 0.5, pts[i]!.y + 0.5); ctx.stroke();
        }
        const h = pts[pts.length - 1]!;
        ctx.shadowColor = "#fff"; ctx.shadowBlur = 14; ctx.fillStyle = "#fff"; ctx.fillRect(h.x - 1.5, h.y - 1.5, 4, 4); ctx.shadowBlur = 0;
      }
      ctx.globalCompositeOperation = "source-over";
    };

    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - (last || t)) / 1000);
      last = t;
      update(dt); draw();
      raf = on ? requestAnimationFrame(frame) : 0;
    };
    const start = () => { if (!raf && on && !still && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };

    measure();
    if (still) { for (let i = 0; i < 160; i++) update(1 / 60); draw(); }
    const ro = new ResizeObserver(() => { measure(); if (still) draw(); });
    ro.observe(cv);
    // the hero's words rise into place on load; measure again once they've settled
    const settle = setTimeout(measure, 1200);
    const io = new IntersectionObserver(([e]) => { on = !!e?.isIntersecting; if (on) start(); else stop(); });
    io.observe(cv);
    const vis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", vis);
    // the canvas lets clicks through, so the pointer is read off the hero around it
    const host = cv.parentElement!;
    const at = (e: PointerEvent) => { const r = cv.getBoundingClientRect(); ptr.x = e.clientX - r.left; ptr.y = e.clientY - r.top; };
    const move = (e: PointerEvent) => { at(e); ptr.on = e.pointerType === "mouse"; };
    const leave = () => { ptr.on = false; ptr.cell = -1; };
    const down = (e: PointerEvent) => {
      // only on the background, not on the bar, links or buttons
      if ((e.target as Element).closest("a, button, input, textarea, select, label, [role=option], .sc-comp")) return;
      at(e);
      const p = nearest(ptr.x, ptr.y);
      for (let i = 0; i < 3; i++) launch(p, 9 + i * 1.5);
      for (const [a, b] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) light(p.x + a!, p.y + b!, 1);
      if (still) draw();
    };
    if (!still) { host.addEventListener("pointermove", move); host.addEventListener("pointerleave", leave); }
    host.addEventListener("pointerdown", down);
    start();
    return () => {
      stop(); ro.disconnect(); io.disconnect(); clearTimeout(settle); document.removeEventListener("visibilitychange", vis);
      host.removeEventListener("pointermove", move); host.removeEventListener("pointerleave", leave); host.removeEventListener("pointerdown", down);
    };
  }, [target]);
  return <canvas ref={ref} className={className} aria-hidden />;
}

const rnd = (n: number) => Math.floor(Math.random() * (n + 1));
