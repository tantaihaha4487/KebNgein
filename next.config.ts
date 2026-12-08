import type { NextConfig } from "next";
import { X_ROBOTS_TAG_VALUE } from "./src/lib/security/bot-guard";

const isProd = process.env.NODE_ENV === "production";

const cspDirectives = [
  "default-src 'self'",
  // Next.js hydration uses inline scripts; tesseract.js OCR uses WASM + CDN worker/core.
  // Dev mode (Turbopack) also requires 'unsafe-eval'.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isProd ? "" : " 'unsafe-eval'"} https://cdn.jsdelivr.net`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://lh3.googleusercontent.com",
  "font-src 'self' data:",
  "connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Robots-Tag", value: X_ROBOTS_TAG_VALUE },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  { key: "Content-Security-Policy", value: cspDirectives },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  ...(process.env.DOCKER_BUILD === "1"
    ? {
        output: "standalone" as const,
        // The evaluated slip QR worker resolves jsqr at runtime, outside of Next.js file tracing.
        outputFileTracingIncludes: { "/*": ["node_modules/jsqr/**/*"] },
      }
    : {}),
  poweredByHeader: false,
  images: {
    // The app serves images directly; keep the unused optimization endpoint closed.
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  async headers() {
    return [
      {
        // Email clients that support web fonts load these public files cross-origin.
        source: "/fonts/:file(.*\\.woff2)",
        headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      },
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      // Later rules override earlier ones for the same header key: uploaded files are
      // served in a sandbox so they can never run script in the app origin.
      {
        source: "/api/slips/:slipId/file",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox" }],
      },
      {
        source: "/api/member/problem-reports/:reportId/screenshot",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox" }],
      },
      {
        source: "/api/treasury/entries/:entryId/receipt",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; sandbox" }],
      },
    ];
  },
  // No '*' here: it switches off the dev-server cross-origin guard entirely, which would let any
  // site open in the developer's browser call localhost:3000 and read the response under their
  // logged-in session. Listing the loopback host is all the guard needs.
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
