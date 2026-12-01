import type { Model } from "./api/types";

/** Dev-only stand-ins in the catalog (hollow-echo and friends): never the default pick. */
export const isDevModel = (m: Pick<Model, "id">) => m.id.startsWith("hollow-");

/** The model a page should start on: a real one that is online, else any online one, else the first listed. */
export function pickModel<T extends Pick<Model, "id"> & { hollow: { available: boolean } }>(list: T[]): T | undefined {
  return list.find((m) => m.hollow.available && !isDevModel(m)) ?? list.find((m) => m.hollow.available) ?? list[0];
}
