// The Hollow mark (stand-in artwork for now: a flame trident). The PNG's alpha is used as a mask, so the mark is
// drawn in currentColor and takes the colour of wherever it sits. The earlier vector mark is in git history.
const MASK = "url(/brand/hollow-mark.png) center / contain no-repeat";
export function Mark({ size = 22, className }: { size?: number | string; className?: string }) {
  return <span className={className} aria-hidden style={{ display: "inline-block", flex: "none", width: size, height: size, background: "currentColor", WebkitMask: MASK, mask: MASK }} />;
}

export function Wordmark({ className, fluid }: { className?: string; fluid?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`} style={{ fontFamily: "var(--font-sans)", fontWeight: 500, letterSpacing: "-0.04em", textTransform: "uppercase", color: "var(--fg-strong)", fontSize: fluid ? "max(20px, calc(32 * var(--u)))" : 20, lineHeight: 1 }}>
      <Mark size={fluid ? "0.9em" : 18} />
      <span>Hollow</span>
    </span>
  );
}

/** Small "Beta" pill. Which features carry it is decided in lib/beta.ts. */
export function BetaTag({ className }: { className?: string }) {
  return <span className={`beta-tag ${className ?? ""}`}>Beta</span>;
}

/** One-line notice at the top of a beta feature's page. */
export function BetaNote({ feature }: { feature: string }) {
  return (
    <p className="beta-note" role="note">
      <BetaTag /><span><b>{feature}</b> is in beta. It can change or break while we build it, and test data may be reset. Start with small amounts.</span>
    </p>
  );
}
