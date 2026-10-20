import assert from "node:assert/strict";
import test from "node:test";
import { getCohortClosedPageDecision } from "@/components/onboarding/cohort-closed-guard";

test("cohort-closed page sends signed-out users to sign-in and active users home", () => {
  assert.equal(getCohortClosedPageDecision(null), "sign-in");
  assert.equal(getCohortClosedPageDecision("active"), "active-home");
});

test("cohort-closed page is visible only to signed-in non-active users", () => {
  for (const status of ["onboarding", "pending", "rejected", "disabled"] as const) {
    assert.equal(getCohortClosedPageDecision(status), "show", `${status} should see the page`);
  }
});
