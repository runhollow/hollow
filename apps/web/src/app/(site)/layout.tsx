import { RouteBetaNote } from "@/components/beta-route";
import { ThemeTween } from "@/components/site/frame";
import { RevealAll, SmoothScroll } from "@/components/site/motion";
import { ScoutFooter, ScoutNav } from "@/components/scout/scout";
import "../(scout)/scout.css";

// Docs, models, proof and status: the landing's header, footer, palette and type (data-theme="scout").
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <SmoothScroll>
      <div id="site" className="site" data-tone="ink" data-theme="scout">
        <ScoutNav />
        <RouteBetaNote />
        <main id="main">{children}</main>
        <ScoutFooter />
      </div>
      <ThemeTween />
      <RevealAll />
    </SmoothScroll>
  );
}
