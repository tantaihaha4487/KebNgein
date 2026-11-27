import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { publicUrl, resolvePublicOrigin } from "@/lib/http/public-url";

describe("publicUrl / resolvePublicOrigin", () => {
  const origAppUrl = process.env.APP_URL;
  const origAuthUrl = process.env.AUTH_URL;

  afterEach(() => {
    if (origAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = origAppUrl;

    if (origAuthUrl === undefined) delete process.env.AUTH_URL;
    else process.env.AUTH_URL = origAuthUrl;
  });

  test("prefers configured APP_URL / AUTH_URL over spoofed x-forwarded-host (blocks Host Header Injection)", () => {
    process.env.APP_URL = "https://kebngein.example.com/some/path";
    const request = new Request("http://0.0.0.0:3000/api/auth/refresh", {
      headers: {
        "x-forwarded-host": "evil.attacker.example",
        "x-forwarded-proto": "http",
        host: "evil.attacker.example",
      },
    });
    assert.equal(resolvePublicOrigin(request), "https://kebngein.example.com");
    assert.equal(publicUrl("/admin", request).toString(), "https://kebngein.example.com/admin");
  });

  test("falls back to AUTH_URL when APP_URL is unset", () => {
    delete process.env.APP_URL;
    process.env.AUTH_URL = "https://auth.kebngein.example.com";
    const request = new Request("http://0.0.0.0:3000/api/onboarding/pdpa", {
      headers: { "x-forwarded-host": "spoofed.example" },
    });
    assert.equal(
      publicUrl("/onboarding/student-id", request).toString(),
      "https://auth.kebngein.example.com/onboarding/student-id"
    );
  });

  test("uses validated x-forwarded-host and x-forwarded-proto when APP_URL/AUTH_URL are unset", () => {
    delete process.env.APP_URL;
    delete process.env.AUTH_URL;
    const request = new Request("http://0.0.0.0:3000/api/auth/refresh", {
      headers: {
        "x-forwarded-host": "localhost:18080",
        "x-forwarded-proto": "http",
      },
    });
    assert.equal(publicUrl("/admin", request).toString(), "http://localhost:18080/admin");
  });

  test("rejects malformed or internal 0.0.0.0 host headers and falls back to request.url origin", () => {
    delete process.env.APP_URL;
    delete process.env.AUTH_URL;
    for (const badHost of ["evil.com/foo", "user@evil.com", "0.0.0.0:3000", "bad..host.com"]) {
      const request = new Request("https://fallback.example.com/api/auth/refresh", {
        headers: {
          "x-forwarded-host": badHost,
          "x-forwarded-proto": "https",
        },
      });
      assert.equal(resolvePublicOrigin(request), "https://fallback.example.com");
    }
  });
});
