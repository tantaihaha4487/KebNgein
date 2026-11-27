import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { publicUrl } from "@/lib/http/public-url";

describe("publicUrl", () => {
  test("uses x-forwarded-host and x-forwarded-proto instead of internal 0.0.0.0:3000", () => {
    const request = new Request("http://0.0.0.0:3000/api/auth/refresh", {
      headers: {
        "x-forwarded-host": "localhost:18080",
        "x-forwarded-proto": "http",
      },
    });
    assert.equal(publicUrl("/admin", request).toString(), "http://localhost:18080/admin");
  });

  test("preserves https domain behind Cloudflare Tunnel + Nginx", () => {
    const request = new Request("http://0.0.0.0:3000/api/onboarding/pdpa", {
      headers: {
        "x-forwarded-host": "kebngein.example.com",
        "x-forwarded-proto": "https",
      },
    });
    assert.equal(
      publicUrl("/onboarding/student-id", request).toString(),
      "https://kebngein.example.com/onboarding/student-id"
    );
  });

  test("falls back to APP_URL when host is 0.0.0.0 and forwarded headers are absent", () => {
    const prev = process.env.APP_URL;
    process.env.APP_URL = "https://kebngein.example.com";
    try {
      const request = new Request("http://0.0.0.0:3000/api/auth/refresh", {
        headers: { host: "0.0.0.0:3000" },
      });
      assert.equal(publicUrl("/dashboard", request).toString(), "https://kebngein.example.com/dashboard");
    } finally {
      if (prev === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = prev;
    }
  });
});
