"use client";
// Marketing-page motion: Lenis smooth scroll driven by GSAP's ticker, and staggered section entrances.
// Off under prefers-reduced-motion. Content is visible without script: classes are added by JS only.
import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";

export function SmoothScroll({ children }: { children: ReactNode }) {
  const path = usePathname();
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let off = () => {};
    let alive = true;
    (async () => {
      const [{ default: Lenis }, { gsap }, { ScrollTrigger }] = await Promise.all([import("lenis"), import("gsap"), import("gsap/ScrollTrigger")]);
      if (!alive) return;
      gsap.registerPlugin(ScrollTrigger);
      const lenis = new Lenis({ lerp: 0.1, smoothWheel: true });
      lenis.on("scroll", ScrollTrigger.update);
      const tick = (t: number) => lenis.raf(t * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
      // in-page anchors go through Lenis
      const onClick = (e: MouseEvent) => {
        const a = (e.target as HTMLElement).closest("a[href^='#']") as HTMLAnchorElement | null;
        if (!a || a.getAttribute("href") === "#") return;
        const t = document.querySelector(a.getAttribute("href")!);
        if (t) { e.preventDefault(); lenis.scrollTo(t as HTMLElement, { offset: -80 }); }
      };
      document.addEventListener("click", onClick);
      off = () => { gsap.ticker.remove(tick); lenis.destroy(); document.removeEventListener("click", onClick); };
    })();
    return () => { alive = false; off(); };
  }, [path]);
  return <>{children}</>;
}

/** Children of [data-reveal] containers rise in, staggered, once, as the container enters. */
export function RevealAll() {
  const path = usePathname();
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const groups = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]"));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const kids = Array.from((e.target as HTMLElement).querySelectorAll<HTMLElement>(":scope > *"));
        kids.forEach((k, i) => { k.style.setProperty("--delay", `${i * 75}ms`); requestAnimationFrame(() => k.classList.add("in")); });
        io.unobserve(e.target);
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -8% 0px" });
    // display lines rise out of their masks: at once if already on screen, otherwise as they enter
    const lio = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add("in"); lio.unobserve(e.target); }
    }, { threshold: 0.2 });
    for (const el of document.querySelectorAll<HTMLElement>(".lines")) {
      el.classList.add("pre");
      if (el.getBoundingClientRect().top < innerHeight) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in")));
      else lio.observe(el);
    }
    for (const g of groups) {
      const r = g.getBoundingClientRect();
      if (r.top < innerHeight * 0.9) continue; // already on screen: leave it be
      g.querySelectorAll<HTMLElement>(":scope > *").forEach((k) => k.classList.add("will-reveal"));
      io.observe(g);
    }
    return () => { io.disconnect(); lio.disconnect(); };
  }, [path]);
  return null;
}
