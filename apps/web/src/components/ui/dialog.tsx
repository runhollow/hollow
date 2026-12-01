"use client";
import { Dialog as D } from "radix-ui";
import type { ReactNode } from "react";

export function Dialog({ open, onOpenChange, title, description, children, trigger, wide, dismissable = true }: {
  open?: boolean; onOpenChange?: (o: boolean) => void; title: string; description?: ReactNode; children: ReactNode; trigger?: ReactNode; wide?: boolean; dismissable?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <D.Trigger asChild>{trigger}</D.Trigger>}
      <D.Portal>
        <D.Overlay style={{ position: "fixed", inset: 0, background: "rgba(17, 17, 17,.35)", zIndex: 80 }} />
        <D.Content
          data-theme="scout"
          className="panel"
          onEscapeKeyDown={(e) => { if (!dismissable) e.preventDefault(); }}
          onPointerDownOutside={(e) => { if (!dismissable) e.preventDefault(); }}
          style={{ position: "fixed", zIndex: 81, left: "50%", top: "50%", transform: "translate(-50%,-50%)", width: `min(${wide ? 760 : 520}px, calc(100vw - 2rem))`, maxHeight: "calc(100vh - 2rem)", overflow: "auto", boxShadow: "0 30px 80px -20px rgba(17, 17, 17,.3)" }}
        >
          <div className="panel-h">
            <D.Title className="display display-3" style={{ fontSize: "1.25rem" }}>{title}</D.Title>
            {dismissable && <D.Close className="pill pill-sm pill-ghost" aria-label="Close">Close</D.Close>}
          </div>
          <div className="panel-b grid gap-4">
            {description ? <D.Description className="muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
            {children}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
