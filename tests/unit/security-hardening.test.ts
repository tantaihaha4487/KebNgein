import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, test } from "node:test";
import { validateProductionEnvironment } from "@/lib/security/env-guard";
import { decryptSecret, encryptSecret } from "@/lib/security/secret-box";
import { enforceRateLimit, resetRateLimitersForTest } from "@/lib/http/rate-limit";

const VALID_PROD_ENV = {
  NODE_ENV: "production",
  AUTH_SECRET: "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8",
  CRON_SECRET: "cron_secret_16chars_min",
  SLIP_API_ENCRYPTION_KEY: "z9y8x7w6v5u4t3s2r1q0p9o8n7m6l5k4j3i2",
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

  test("passes when all required production secrets are distinct and strong", () => {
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

  test("rejects placeholder, short, or reused SLIP_API_ENCRYPTION_KEY", () => {
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...VALID_PROD_ENV,
          SLIP_API_ENCRYPTION_KEY: "replace_with_separate_openssl_rand_base64_32",
        }),
      /SLIP_API_ENCRYPTION_KEY/
    );
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...VALID_PROD_ENV,
          SLIP_API_ENCRYPTION_KEY: VALID_PROD_ENV.AUTH_SECRET,
        }),
      /must differ from AUTH_SECRET/
    );
  });
});

describe("secret-box production key isolation", () => {
  const original = {
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PHASE: process.env.NEXT_PHASE,
    AUTH_SECRET: process.env.AUTH_SECRET,
    SLIP_API_ENCRYPTION_KEY: process.env.SLIP_API_ENCRYPTION_KEY,
  };

  afterEach(() => {
    const env = process.env as Record<string, string | undefined>;
    for (const [k, v] of Object.entries(original)) {
      if (v === undefined) delete env[k];
      else env[k] = v;
    }
  });

  test("refuses AUTH_SECRET fallback in production runtime", () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    delete env.NEXT_PHASE;
    env.AUTH_SECRET = VALID_PROD_ENV.AUTH_SECRET;
    delete env.SLIP_API_ENCRYPTION_KEY;

    assert.throws(() => encryptSecret("secret-api-key"), /SLIP_API_ENCRYPTION_KEY/);
  });

  test("encrypts and decrypts cleanly with dedicated key in production", () => {
    const env = process.env as Record<string, string | undefined>;
    env.NODE_ENV = "production";
    delete env.NEXT_PHASE;
    env.AUTH_SECRET = VALID_PROD_ENV.AUTH_SECRET;
    env.SLIP_API_ENCRYPTION_KEY = VALID_PROD_ENV.SLIP_API_ENCRYPTION_KEY;

    const ciphertext = encryptSecret("my-vendor-token-1234");
    assert.equal(decryptSecret(ciphertext), "my-vendor-token-1234");
  });
});

describe("hardened rate-limit policies & headers", () => {
  afterEach(() => {
    resetRateLimitersForTest();
  });

  test("enforces adminExportImport and securityAlert limits", async () => {
    resetRateLimitersForTest({
      useMemory: true,
      pointsOverride: { adminExportImport: 2, securityAlert: 1 },
    });

    assert.equal(await enforceRateLimit("adminExportImport", "admin-1"), null);
    assert.equal(await enforceRateLimit("adminExportImport", "admin-1"), null);
    const blocked = await enforceRateLimit("adminExportImport", "admin-1");
    assert.equal(blocked?.status, 429);
    assert.ok(blocked?.headers.get("Retry-After"));

    assert.equal(await enforceRateLimit("securityAlert", "backup"), null);
    assert.equal((await enforceRateLimit("securityAlert", "backup"))?.status, 429);
  });

  test("edge, file download, and cron alert guards remain wired", () => {
    const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

    const nginx = read("deploy/docker/nginx.conf");
    assert.match(nginx, /server_tokens off;/);
    assert.match(nginx, /location \^~ \/api\/cron\/ \{\s*return 404;\s*\}/);
    assert.match(nginx, /proxy_hide_header X-Powered-By;/);
    assert.match(nginx, /add_header X-Robots-Tag "noindex, nofollow, noarchive, nosnippet, noimageindex, noydir" always;/);
    assert.match(nginx, /\$is_blocked_crawler/);
    assert.match(nginx, /sitemap/);

    const hostNginx = read("deploy/nginx/kebngein.conf.example");
    assert.match(hostNginx, /add_header X-Robots-Tag "noindex, nofollow, noarchive, nosnippet, noimageindex, noydir" always;/);
    assert.match(hostNginx, /\$is_blocked_crawler/);

    const nextCfg = read("next.config.ts");
    assert.match(nextCfg, /poweredByHeader:\s*false/);
    assert.match(nextCfg, /Cross-Origin-Resource-Policy/);
    assert.match(nextCfg, /"X-Robots-Tag",\s*value:\s*"noindex, nofollow, noarchive, nosnippet, noimageindex, noydir"/);

    for (const fileRoute of [
      "src/app/api/slips/[slipId]/file/route.ts",
      "src/app/api/treasury/entries/[entryId]/receipt/route.ts",
    ]) {
      const src = read(fileRoute);
      assert.match(src, /enforceRateLimit\("fileDownload"/);
      assert.match(src, /"X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet, noimageindex, noydir"/);
      assert.match(src, /"X-Content-Type-Options": "nosniff"/);
      assert.match(src, /"Content-Security-Policy": "default-src 'none'; sandbox"/);
    }

    const securityAlertRoute = read("src/app/api/cron/security-alert/route.ts");
    assert.match(securityAlertRoute, /isAuthorizedCronRequest\(request\)/);
  });
});
