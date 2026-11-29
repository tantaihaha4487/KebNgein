import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/auth.config";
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

  test("falls back to safe host header when x-forwarded-host is 0.0.0.0:3000", () => {
    delete process.env.APP_URL;
    delete process.env.AUTH_URL;
    const request = new Request("https://0.0.0.0:3000/api/onboarding/pdpa", {
      headers: {
        "x-forwarded-host": "0.0.0.0:3000",
        "x-forwarded-proto": "https",
        host: "dssi-kebngein.otamunic.app",
      },
    });
    assert.equal(resolvePublicOrigin(request), "https://dssi-kebngein.otamunic.app");
  });

  test("middleware authorized callback never redirects to 0.0.0.0 when APP_URL or host header is present", () => {
    process.env.APP_URL = "https://dssi-kebngein.otamunic.app";
    const request = new NextRequest("https://0.0.0.0:3000/dashboard", {
      headers: {
        host: "dssi-kebngein.otamunic.app",
        "x-forwarded-proto": "https",
      },
    });

    const onboardingRedirect = authConfig.callbacks.authorized({
      auth: {
        user: {
          id: "u1",
          role: "member",
          isSuperAdmin: false,
          isGroupAdmin: false,
          groupId: null,
          status: "onboarding",
          studentRecordId: null,
        },
        expires: "2099-01-01T00:00:00.000Z",
      },
      request,
    });
    assert.ok(onboardingRedirect instanceof Response);
    assert.equal(
      onboardingRedirect.headers.get("location"),
      "https://dssi-kebngein.otamunic.app/onboarding"
    );

    const nonAdminRedirect = authConfig.callbacks.authorized({
      auth: {
        user: {
          id: "u1",
          role: "member",
          isSuperAdmin: false,
          isGroupAdmin: false,
          groupId: "g1",
          status: "active",
          studentRecordId: "s1",
        },
        expires: "2099-01-01T00:00:00.000Z",
      },
      request: new NextRequest("https://0.0.0.0:3000/admin", {
        headers: {
          host: "dssi-kebngein.otamunic.app",
          "x-forwarded-proto": "https",
        },
      }),
    });
    assert.ok(nonAdminRedirect instanceof Response);
    assert.equal(
      nonAdminRedirect.headers.get("location"),
      "https://dssi-kebngein.otamunic.app/dashboard"
    );
  });

  test("no route or auth callback builds redirect URLs directly from request.url or request.nextUrl", () => {
    const srcRoot = path.join(process.cwd(), "src");
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) files.push(full);
      }
    };
    walk(srcRoot);

    const offenders: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, "utf8");
      if (/new URL\(\s*[^,)]+,\s*(?:request\.url|request\.nextUrl)\s*\)/.test(content)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
    assert.deepEqual(offenders, []);
  });
});
