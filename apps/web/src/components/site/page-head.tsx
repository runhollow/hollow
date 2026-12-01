import type { ReactNode } from "react";
import { Label } from "../ui/bits";

export function PageHead({ label, lines, children }: { label: string; lines: string[]; children?: ReactNode }) {
  return (
    <section data-theme="ink" className="relative" style={{ paddingTop: "calc(var(--hdr, 64px) + clamp(3rem, 8vw, 8rem))", paddingBottom: "clamp(3rem, 6vw, 6rem)" }}>
      <div className="frame grid-12 gap-y-8 items-end">
        <div className="col-span-12 lg:col-span-8 grid gap-6">
          <Label>{label}</Label>
          <h1 className="display display-2">{lines.map((l, i) => <span key={l} className={`line ${i % 2 ? "c" : ""}`}>{l}</span>)}</h1>
        </div>
        {children && <div className="col-span-12 lg:col-span-4 mono-body">{children}</div>}
      </div>
    </section>
  );
}
