import { RouteBetaNote } from "@/components/beta-route";
import { ThemeTween } from "@/components/site/frame";
import { RevealAll, SmoothScroll } from "@/components/site/motion";
import { Dock, Foot } from "@/components/v2/v2";
import "../(scout)/scout.css";
import "@/components/v2/v2.css";

// Docs, models, proof and status: the homepage's paper, type, floating dock and footer (data-theme="scout").
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <SmoothScroll>
      <div id="site" className="site" data-tone="ink" data-theme="scout">
        <RouteBetaNote />
        <main id="main">{children}</main>
        <div className="v2"><Foot /></div>
      </div>
      <div className="v2"><Dock always /></div>
      <ThemeTween />
      <RevealAll />
    </SmoothScroll>
  );
}
