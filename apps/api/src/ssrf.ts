// SSRF guard for user-supplied URLs (webhooks, image inputs): https only, and the host must resolve to public IPs.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { ApiError } from "@hollow/shared";

export function isPrivateIp(ip: string) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
    return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertPublicUrl(raw: string, allowInsecureLocal = false) {
  let u: URL;
  try { u = new URL(raw); } catch { throw new ApiError("invalid_request", "Not a valid URL"); }
  if (allowInsecureLocal && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return u;
  if (u.protocol !== "https:") throw new ApiError("invalid_request", "Only https URLs are allowed");
  if (u.username || u.password) throw new ApiError("invalid_request", "URLs with credentials are not allowed");
  const addrs = isIP(u.hostname) ? [{ address: u.hostname }] : await lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new ApiError("invalid_request", "That host does not resolve");
  if (addrs.some((a) => isPrivateIp(a.address))) throw new ApiError("invalid_request", "That host resolves to a private address");
  return u;
}
