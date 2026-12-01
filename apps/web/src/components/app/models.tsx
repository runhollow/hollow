// Shared bits for the model catalog and the model page.
import { Chip } from "../ui/bits";
import { perMillion } from "@/lib/money";
import type { Model, ModelPrice } from "@/lib/api/types";

export const priceLine = (p: ModelPrice | null | undefined, unit: string | null) =>
  !p ? "—" : p.per_unit !== undefined ? `${perMillion(p.per_unit)} / ${unit ?? "unit"}` : `${perMillion(p.input_per_1m ?? 0)} in · ${perMillion(p.output_per_1m ?? 0)} out`;

export const saving = (m: Model) => {
  const a = m.hollow.price, b = m.hollow.list_price;
  if (!b) return null;
  const mine = (a.input_per_1m ?? 0) + (a.output_per_1m ?? 0) + (a.per_unit ?? 0);
  const list = (b.input_per_1m ?? 0) + (b.output_per_1m ?? 0) + (b.per_unit ?? 0);
  return list > 0 ? Math.round((1 - mine / list) * 100) : null;
};

export function ModelTags({ m }: { m: Model }) {
  return (
    <div className="mdl-tags">
      {m.hollow.tier === "sealed" ? <Chip tone="ok">sealed</Chip> : <Chip>anonymized</Chip>}
      {m.hollow.free_trial && <Chip tone="ok">free to try</Chip>}
      {m.hollow.vision && <Chip>vision</Chip>}
      {m.hollow.tools && <Chip>tools</Chip>}
      {!m.hollow.available && <Chip tone="warn">offline</Chip>}
    </div>
  );
}


/** The number a price is compared by: input per 1M tokens, or the per-unit price. */
export const headline = (p: ModelPrice | null | undefined) => (!p ? null : p.per_unit !== undefined ? p.per_unit : p.input_per_1m ?? 0);

/** USD for one call: tokens for chat and embeddings, units (images, seconds, songs) for media. Null when there is no such price. */
export function callCost(p: ModelPrice | null | undefined, tin: number, tout: number, units: number) {
  if (!p) return null;
  if (p.per_unit !== undefined) return p.per_unit * units;
  return ((p.input_per_1m ?? 0) * tin + (p.output_per_1m ?? 0) * tout) / 1e6;
}

export const UNIT_NOTE: Record<Model["hollow"]["kind"], string> = { chat: "per 1M tokens in", embedding: "per 1M tokens", image: "per image", video: "per second", audio: "per track" };
