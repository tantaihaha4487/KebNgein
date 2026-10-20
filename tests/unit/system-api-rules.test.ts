import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { CohortServiceError } from "@/lib/cohorts/service-error";
import { systemServiceError } from "@/app/api/admin/system/route-helpers";

const apiRoot = join(process.cwd(), "src/app/api/admin/system");

function routeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? routeFiles(path) : entry.name === "route.ts" ? [path] : [];
  });
}

test("every system API route applies same-origin validation and the Super admin guard", () => {
  const routes = routeFiles(apiRoot);
  assert.ok(routes.length >= 10, "expected the complete system API surface to be present");
  for (const route of routes) {
    // A route may delegate to a sibling handler.ts factory (e.g. batches/preview); check both.
    const handler = join(dirname(route), "handler.ts");
    const source = readFileSync(route, "utf8") + (existsSync(handler) ? readFileSync(handler, "utf8") : "");
    assert.match(source, /rejectCrossSiteRequest\(request\)/, `${route} must check request origin`);
    assert.match(source, /authorizeSystemSuperAdmin\(\)|requireSuperAdmin\b/, `${route} must enforce Super admin access`);
  }
});

test("Super admin service errors become 4xx Thai API messages", async () => {
  const response = systemServiceError(new CohortServiceError("ไม่สามารถลดสิทธิ์ Super admin ของตนเองได้", 409));
  assert.ok(response);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /ไม่สามารถลดสิทธิ์/);

  const envSource = systemServiceError(new CohortServiceError("Super admin จาก ADMIN_EMAILS ต้องนำอีเมลออกจากตัวแปรสภาพแวดล้อม", 409));
  assert.ok(envSource);
  assert.equal(envSource.status, 409);
  assert.match((await envSource.json()).error, /ADMIN_EMAILS/);
});
