import assert from "node:assert/strict";
import test from "node:test";
import { rewriteCohortSwitchPath } from "@/components/nav/cohort-switcher-path";

test("switching cohorts keeps the first cohort sub-path and drops entity ids", () => {
  assert.equal(rewriteCohortSwitchPath("/admin/66/payments/abc123", "67"), "/admin/67/payments");
  assert.equal(rewriteCohortSwitchPath("/admin/66/collections/new", "67"), "/admin/67/collections");
  assert.equal(rewriteCohortSwitchPath("/admin/66", "67"), "/admin/67");
});

test("switching from a system or overview route opens the selected cohort dashboard", () => {
  assert.equal(rewriteCohortSwitchPath("/admin", "67"), "/admin/67");
  assert.equal(rewriteCohortSwitchPath("/admin/system/pending", "67"), "/admin/67");
});
