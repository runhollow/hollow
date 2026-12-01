"use client";
// Download buttons for Windows, macOS and Android. Hollow installs as a web app (PWA): where the browser offers its
// install dialog (Chrome and Edge on desktop, Chrome on Android) the matching button opens it; otherwise the button
// shows that platform's steps.
import { useEffect, useState } from "react";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
type OS = "windows" | "macos" | "android";
const OSES: { k: OS; label: string; steps: string }[] = [
  { k: "windows", label: "Windows", steps: "In Chrome or Edge: open the menu (⋮ or …), then Install Hollow (Edge: Apps, then Install this site as an app)." },
  { k: "macos", label: "macOS", steps: "In Chrome: menu, Cast, save and share, then Install page as app. In Safari: File, then Add to Dock." },
  { k: "android", label: "Android", steps: "In Chrome: open the menu (⋮), then Install app or Add to Home screen." },
];

function detect(): OS | null {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua) && !/iPhone|iPad/i.test(ua)) return "macos";
  return null;
}

export function InstallButtons({ btn, note }: { btn: string; note?: string }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [mine, setMine] = useState<OS | null>(null);
  const [open, setOpen] = useState<OS | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    setMine(detect());
    setInstalled(matchMedia("(display-mode: standalone)").matches);
    const on = (e: Event) => { e.preventDefault(); setPrompt(e as InstallPrompt); };
    const done = () => { setInstalled(true); setPrompt(null); };
    addEventListener("beforeinstallprompt", on);
    addEventListener("appinstalled", done);
    return () => { removeEventListener("beforeinstallprompt", on); removeEventListener("appinstalled", done); };
  }, []);
  const click = async (k: OS) => {
    if (prompt && k === mine) { await prompt.prompt(); const r = await prompt.userChoice; if (r.outcome === "accepted") setInstalled(true); setPrompt(null); return; }
    setOpen(open === k ? null : k);
  };
  const shown = OSES.find((o) => o.k === open);
  return (
    <div className={note} style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {OSES.map((o) => (
          <button key={o.k} type="button" className={btn} onClick={() => click(o.k)} aria-expanded={open === o.k}>
            Download for {o.label}{o.k === mine ? (installed ? " · installed" : " · this device") : ""}
          </button>
        ))}
      </div>
      {shown && (
        <p role="status" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
          {shown.k !== mine && mine ? `Open this page on your ${shown.label} device, then press the button again. ` : ""}{shown.steps} It opens straight into the chat with its own icon.
        </p>
      )}
    </div>
  );
}
