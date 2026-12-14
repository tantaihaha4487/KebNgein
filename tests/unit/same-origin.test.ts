import { afterEach, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

const URL_BASE = "https://kebngein.example/api/admin/system/users/abc/role";

function post(headers: Record<string, string>, method = "POST"): Request {
  return new Request(URL_BASE, { method, headers: { host: "kebngein.example", ...headers } });
}

describe("rejectCrossSiteRequest", () => {
  const original = { APP_URL: process.env.APP_URL, AUTH_URL: process.env.AUTH_URL };
  beforeEach(() => {
    process.env.APP_URL = "https://kebngein.example";
    delete process.env.AUTH_URL;
  });
  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  test("allows a same-origin browser form post", () => {
    assert.equal(rejectCrossSiteRequest(post({ "sec-fetch-site": "same-origin", origin: "https://kebngein.example" })), null);
  });

  // The case SameSite=Lax does not cover: a sibling subdomain is same-site, so the
  // session cookie is attached — only this guard stops the forged admin action.
  test("rejects a same-site sibling subdomain post", async () => {
    const response = rejectCrossSiteRequest(post({ "sec-fetch-site": "same-site", origin: "https://student-pages.kebngein.example" }));
    assert.equal(response?.status, 403);
    assert.ok((await response?.json()).error);
  });

  test("rejects cross-site and user-initiated fetch metadata", () => {
    for (const site of ["cross-site", "none"]) {
      assert.equal(rejectCrossSiteRequest(post({ "sec-fetch-site": site }))?.status, 403, site);
    }
  });

  test("falls back to Origin when Sec-Fetch-Site is absent", () => {
    assert.equal(rejectCrossSiteRequest(post({ origin: "https://kebngein.example" })), null);
    assert.equal(rejectCrossSiteRequest(post({ origin: "https://evil.kebngein.example" }))?.status, 403);
    assert.equal(rejectCrossSiteRequest(post({ origin: "null" }))?.status, 403);
  });

  test("accepts the configured public host behind a proxy that rewrites Host", () => {
    const request = new Request(URL_BASE, { method: "POST", headers: { host: "internal:3000", origin: "https://kebngein.example" } });
    assert.equal(rejectCrossSiteRequest(request), null);
  });

  test("prefers x-forwarded-host over host", () => {
    delete process.env.APP_URL;
    const request = new Request(URL_BASE, {
      method: "POST",
      headers: { host: "internal:3000", "x-forwarded-host": "preview.kebngein.example", origin: "https://preview.kebngein.example" },
    });
    assert.equal(rejectCrossSiteRequest(request), null);
  });

  test("allows requests with neither header (no browser ambient authority)", () => {
    assert.equal(rejectCrossSiteRequest(post({})), null);
  });

  test("never blocks safe methods, e.g. a slip link opened from an email", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      assert.equal(rejectCrossSiteRequest(post({ "sec-fetch-site": "cross-site", origin: "https://mail.example" }, method)), null, method);
    }
  });
});

describe("every cookie-authorized mutation route applies the guard first", () => {
  const apiRoot = path.join(process.cwd(), "src/app/api");
  const routeFiles: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry === "route.ts") routeFiles.push(full);
    }
  };
  walk(apiRoot);

  // Auth.js has its own CSRF token; cron routes authorize by bearer secret, not cookies.
  const exempt = (file: string) => {
    const relative = path.relative(apiRoot, file).split(path.sep).join("/");
    return relative.startsWith("auth/") || relative.startsWith("cron/");
  };

  let handlerCount = 0;
  for (const file of routeFiles.filter((f) => !exempt(f))) {
    const source = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
    const handlers = [...source.matchAll(/export async function (POST|PUT|PATCH|DELETE)\([\s\S]*?\) \{\n([\s\S]*?)\n/g)];
    for (const [, method, firstLine] of handlers) {
      handlerCount++;
      test(`${path.relative(apiRoot, file)} ${method}`, () => {
        assert.match(firstLine, /const crossSite = rejectCrossSiteRequest\(request\);/);
      });
    }
  }

  test("found mutation handlers to check", () => {
    assert.ok(handlerCount > 20, `Only found ${handlerCount} mutation handlers`);
  });
});
