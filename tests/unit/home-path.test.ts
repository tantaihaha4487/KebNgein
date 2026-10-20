import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { homePathFor } from "@/lib/auth/home-path";

describe("homePathFor", () => {
  test("routes each status to its page", () => {
    assert.equal(homePathFor({ status: "active", role: "admin" }), "/admin");
    assert.equal(homePathFor({ status: "active", role: "member" }), "/dashboard");
    assert.equal(homePathFor({ status: "pending", role: "member" }), "/onboarding/pending");
    assert.equal(homePathFor({ status: "rejected", role: "member" }), "/onboarding/rejected");
    assert.equal(homePathFor({ status: "disabled", role: "admin" }), "/onboarding/disabled");
    assert.equal(homePathFor({ status: "onboarding", role: "member" }), "/onboarding");
  });
});

describe("server components never redirect straight to an active home", () => {
  // auth() in a server component sees fresh DB claims but can't rewrite the cookie
  // middleware routes on, so a direct redirect to /dashboard or /admin from a status
  // page loops back to that page. They must go through /api/auth/refresh.
  const pages: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry === "page.tsx") pages.push(full);
    }
  };
  walk(path.join(process.cwd(), "src", "app"));

  test("no page redirects to /dashboard or /admin based on session status", () => {
    const adminEntry = path.join(process.cwd(), "src", "app", "(admin)", "admin", "page.tsx");
    const offenders = pages.filter((file) =>
      file !== adminEntry && /redirect\([^)]*["']\/(dashboard|admin)["']/.test(readFileSync(file, "utf8"))
    );
    assert.deepEqual(offenders, []);

    // /admin redirects a signed-in non-admin away after a role check, while group admins
    // enter their own cohort route. Neither path is a status transition that can loop.
    const adminEntrySource = readFileSync(adminEntry, "utf8");
    assert.match(adminEntrySource, /requireAnyAdmin/);
    assert.match(adminEntrySource, /redirect\(`\/admin\/\$\{cohort\.cohortCode\}`\)/);
  });
});
