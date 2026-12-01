"use client";
import { usePathname } from "next/navigation";
import { BetaNote } from "./brand";
import { betaFeature } from "@/lib/beta";

/** The beta notice for whatever page is open, if that page's feature is still in lib/beta.ts. */
export function RouteBetaNote() {
  const f = betaFeature(usePathname());
  return f ? <BetaNote feature={f} /> : null;
}
