// accountRef: the bytes32 a user passes to DepositVault.deposit. It is the account uuid, left-padded.
import type { Hex } from "viem";

export const accountRef = (uuid: string): Hex => `0x${uuid.replace(/-/g, "").toLowerCase().padStart(64, "0")}`;

export function uuidFromRef(ref: Hex): string | null {
  const h = ref.slice(2).toLowerCase();
  if (h.length !== 64 || !/^0{32}[0-9a-f]{32}$/.test(h)) return null;
  const u = h.slice(32);
  return `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}`;
}
