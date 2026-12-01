import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://127.0.0.1:8080";
const isProd = process.env.NODE_ENV === "production";

// The API's cookies (hollow_session, hollow_trial) only work same-origin, so the browser talks to this origin and
// Next forwards to the API. /v1 CORS is `*` without credentials, which is why a direct cross-origin call can't
// carry the session.
// /status is also a page here, so the API's /status JSON is reached at /_api/status.
const proxied = ["/api/:path*", "/v1/:path*", "/openapi.json", "/healthz", "/readyz"];

const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'" + (isProd ? "" : " 'unsafe-eval'"),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  // wallets talk to their own RPCs from the extension; the page reads the chain through these
  `connect-src 'self' ${process.env.NEXT_PUBLIC_RPC_URLS ?? "http://127.0.0.1:8545"} https://*.walletconnect.com wss://*.walletconnect.com wss://*.walletconnect.org`,
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const config: NextConfig = {
  transpilePackages: ["@hollow/sdk", "@hollow/chain", "@hollow/shared"],
  // The workspace uses TypeScript 7 (native), which has no JS compiler API for Next to call. Types are
  // checked by `npm run typecheck -w @hollow/web` instead, and that check gates the build in CI.
  typescript: { ignoreBuildErrors: true },
  poweredByHeader: false,
  async rewrites() {
    return [...proxied.map((source) => ({ source, destination: `${API_URL}${source}` })), { source: "/_api/status", destination: `${API_URL}/status` }];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default config;
