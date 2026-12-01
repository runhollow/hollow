"use client";
// The static field: a sheet of cloth-like noise, ordered-dithered into square pixels. The cursor parts it a
// little, and scroll progress (uLift, 0→1) thins it out: the static lifts. One WebGL context, paused while
// off-screen or hidden, a static frame under prefers-reduced-motion, and a plain dark field without WebGL.
import { useEffect, useRef } from "react";

const vert = /* glsl */ `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const frag = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec2 uMouse;
uniform float uLift;
uniform float uCell;
uniform vec3 uInk;
uniform vec3 uFog;
uniform vec3 uSignal;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
float bayer4(vec2 p) {
  vec2 q = mod(p, 4.0);
  int x = int(q.x), y = int(q.y);
  int i = x + y * 4;
  float m[16];
  m[0]=0.0; m[1]=8.0; m[2]=2.0; m[3]=10.0; m[4]=12.0; m[5]=4.0; m[6]=14.0; m[7]=6.0;
  m[8]=3.0; m[9]=11.0; m[10]=1.0; m[11]=9.0; m[12]=15.0; m[13]=7.0; m[14]=13.0; m[15]=5.0;
  for (int k = 0; k < 16; k++) { if (k == i) return (m[k] + 0.5) / 16.0; }
  return 0.5;
}

void main() {
  vec2 cell = floor(gl_FragCoord.xy / uCell);
  vec2 uv = (cell * uCell) / uRes;
  vec2 p = uv * vec2(uRes.x / uRes.y, 1.0);

  // folds: long diagonal waves, like fabric hanging from the top edge
  float t = uTime * 0.06;
  vec2 q = vec2(fbm(p * 1.4 + vec2(0.0, t)), fbm(p * 1.4 + vec2(5.2, -t)));
  float folds = sin((p.x * 3.2 + q.x * 2.4 + p.y * 0.8) * 3.14159 + t * 4.0) * 0.5 + 0.5;
  float cloth = mix(fbm(p * 2.2 + q * 1.6), folds, 0.55);

  // the cursor parts the cloth
  vec2 m = uMouse * vec2(uRes.x / uRes.y, 1.0);
  float d = distance(p, m);
  cloth -= smoothstep(0.28, 0.0, d) * 0.35;

  // lifting: the sheet rises from the bottom and thins
  float edge = smoothstep(uLift * 1.25 - 0.15, uLift * 1.25 + 0.1, uv.y);
  cloth *= mix(1.0, edge, step(0.001, uLift));
  cloth *= 1.0 - uLift * 0.55;

  // vignette so the headline sits on calm ground on the left
  cloth *= smoothstep(-0.1, 0.65, uv.x) * 0.85 + 0.15;

  float th = bayer4(cell);
  float lit = step(th, cloth * 1.1 - 0.12);
  float hi = step(th, cloth * 1.2 - 0.62);
  vec3 col = mix(uInk, uFog * 0.42, lit);
  col = mix(col, uSignal * 0.75, hi * (0.25 + 0.75 * smoothstep(0.5, 0.0, d)));
  gl_FragColor = vec4(col, 1.0);
}
`;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

export function HollowField({ lift, className }: { lift: { current: number }; className?: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let stop = () => {};
    let alive = true;
    (async () => {
      const { Renderer, Program, Mesh, Triangle } = await import("ogl");
      if (!alive) return;
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      let renderer: InstanceType<typeof Renderer>;
      try { renderer = new Renderer({ dpr: Math.min(devicePixelRatio, 1.5), alpha: false, antialias: false }); } catch { return; }
      const gl = renderer.gl;
      gl.canvas.setAttribute("aria-hidden", "true");
      gl.canvas.style.width = "100%";
      gl.canvas.style.height = "100%";
      el.appendChild(gl.canvas);
      const mouse = { x: 0.78, y: 0.55, tx: 0.78, ty: 0.55 };
      const program = new Program(gl, {
        vertex: vert, fragment: frag,
        uniforms: {
          uRes: { value: [1, 1] }, uTime: { value: 0 }, uMouse: { value: [mouse.x, mouse.y] }, uLift: { value: 0 },
          uCell: { value: 3 }, uInk: { value: rgb("#f3f3f3") }, uFog: { value: rgb("#ffffff") }, uSignal: { value: rgb("#2e2e2e") },
        },
      });
      const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });
      const resize = () => {
        const r = el.getBoundingClientRect();
        renderer.setSize(r.width, r.height);
        program.uniforms.uRes.value = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        program.uniforms.uCell.value = Math.round(3 * renderer.dpr);
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(el);
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        mouse.tx = (e.clientX - r.left) / r.width;
        mouse.ty = 1 - (e.clientY - r.top) / r.height;
      };
      window.addEventListener("pointermove", onMove, { passive: true });

      let visible = true;
      const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; if (visible) loop(); }, { threshold: 0 });
      io.observe(el);
      let raf = 0;
      const t0 = performance.now();
      const draw = () => {
        mouse.x += (mouse.tx - mouse.x) * 0.06;
        mouse.y += (mouse.ty - mouse.y) * 0.06;
        program.uniforms.uTime.value = reduce ? 12 : (performance.now() - t0) / 1000;
        program.uniforms.uMouse.value = [mouse.x, mouse.y];
        program.uniforms.uLift.value = lift.current;
        renderer.render({ scene: mesh });
      };
      const loop = () => {
        cancelAnimationFrame(raf);
        const tick = () => {
          if (!visible || document.hidden) return;
          draw();
          if (!reduce) raf = requestAnimationFrame(tick);
        };
        tick();
      };
      const onVis = () => { if (!document.hidden) loop(); };
      document.addEventListener("visibilitychange", onVis);
      // reduced motion still follows scroll, with single frames instead of a loop
      const onScroll = () => { if (reduce) draw(); };
      window.addEventListener("scroll", onScroll, { passive: true });
      loop();
      stop = () => {
        cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
        window.removeEventListener("pointermove", onMove); window.removeEventListener("scroll", onScroll);
        document.removeEventListener("visibilitychange", onVis);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
        gl.canvas.remove();
      };
    })();
    return () => { alive = false; stop(); };
  }, [lift]);

  return <div ref={host} className={className} style={{ background: "var(--ink-950)" }} />;
}
