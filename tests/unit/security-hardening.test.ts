import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import nextConfig from "../../next.config";
import { validateProductionEnvironment } from "@/lib/security/env-guard";

const VALID_PROD_ENV = {
  NODE_ENV: "production",
  AUTH_SECRET: "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8",
  CRON_SECRET: "cron_secret_16chars_min",
};

describe("validateProductionEnvironment", () => {
  test("skips checks outside production or during next build", () => {
    assert.doesNotThrow(() =>
      validateProductionEnvironment({ NODE_ENV: "development", ALLOW_MOCK_AUTH: "true" })
    );
    assert.doesNotThrow(() =>
      validateProductionEnvironment({
        NODE_ENV: "production",
        NEXT_PHASE: "phase-production-build",
      })
    );
  });

  test("passes when required production secrets are strong without requiring SLIP_API_ENCRYPTION_KEY", () => {
    assert.doesNotThrow(() => validateProductionEnvironment(VALID_PROD_ENV));
  });

  test("rejects ALLOW_MOCK_AUTH=true in production", () => {
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...VALID_PROD_ENV,
          ALLOW_MOCK_AUTH: "true",
        }),
      /ALLOW_MOCK_AUTH/
    );
  });

  test("rejects weak or placeholder AUTH_SECRET and CRON_SECRET", () => {
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...VALID_PROD_ENV,
          AUTH_SECRET: "replace_with_openssl_rand_base64_32",
        }),
      /AUTH_SECRET/
    );
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...VALID_PROD_ENV,
          AUTH_SECRET: "too-short",
        }),
      /AUTH_SECRET/
    );
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...VALID_PROD_ENV,
          CRON_SECRET: "short",
        }),
      /CRON_SECRET/
    );
  });
});

describe("HTTP security headers & GridFS response hardening", () => {
  test("next.config.ts disables X-Powered-By and sets CSP + hardening headers", async () => {
    assert.equal(nextConfig.poweredByHeader, false);
    assert.equal(typeof nextConfig.headers, "function");

    const rules = await nextConfig.headers!();
    const catchAll = rules.find((r) => r.source === "/(.*)");
    assert.ok(catchAll);

    const byKey = new Map(catchAll.headers.map((h) => [h.key, h.value]));
    assert.equal(byKey.get("X-Content-Type-Options"), "nosniff");
    assert.equal(byKey.get("X-Frame-Options"), "DENY");
    assert.equal(byKey.get("Referrer-Policy"), "strict-origin-when-cross-origin");
    assert.equal(byKey.get("Permissions-Policy"), "camera=(), microphone=(), geolocation=()");
    assert.equal(byKey.get("Cross-Origin-Opener-Policy"), "same-origin-allow-popups");
    assert.equal(byKey.get("Cross-Origin-Resource-Policy"), "same-origin");

    const csp = byKey.get("Content-Security-Policy") ?? "";
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /form-action 'self' https:\/\/accounts\.google\.com/);
    assert.match(csp, /frame-ancestors 'none'/);
  });

  test("GridFS slip & receipt routes enforce nosniff, sandbox CSP, and inline disposition", () => {
    const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

    for (const fileRoute of [
      "src/app/api/slips/[slipId]/file/route.ts",
      "src/app/api/treasury/entries/[entryId]/receipt/route.ts",
    ]) {
      const src = read(fileRoute);
      assert.match(src, /"X-Content-Type-Options": "nosniff"/);
      assert.match(src, /"Content-Disposition": "inline"/);
      assert.match(src, /"Content-Security-Policy": "default-src 'none'; sandbox"/);
      assert.match(src, /"X-Robots-Tag": "noindex, nofollow, noarchive"/);
    }

    const instrumentation = read("src/instrumentation.ts");
    assert.match(instrumentation, /validateProductionEnvironment\(\)/);
  });
});
