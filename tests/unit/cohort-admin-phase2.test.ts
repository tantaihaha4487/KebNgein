import assert from "node:assert/strict";
import { test } from "node:test";
import { hasSystemSettingsFields } from "@/app/api/admin/[cohort]/settings/route";
import { createUrgentCollectionPost } from "@/app/api/admin/[cohort]/collections/urgent/route";
import { createBillingCyclePost } from "@/app/api/admin/[cohort]/billing-cycles/route";
import { createRunDueCyclesPost } from "@/app/api/admin/[cohort]/billing-cycles/run-due/route";
import type { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";

const archivedGuard = (async () => ({
  user: { id: "admin-id", email: "admin@ubu.ac.th", isSuperAdmin: true },
  cohort: { status: "archived", cohortCode: "66" },
  cohortCode: "66",
  groupId: "cohort-id",
})) as unknown as typeof requireCohortAdminForRoute;

test("archived cohorts reject urgent collection creation with 409", async () => {
  const post = createUrgentCollectionPost(archivedGuard);
  const response = await post(
    new Request("http://localhost/api/admin/66/collections/urgent", { method: "POST" }),
    { params: Promise.resolve({ cohort: "66" }) }
  );

  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /ปิดการใช้งานแล้ว/);
});

test("archived cohorts reject billing-cycle creation with 409", async () => {
  const post = createBillingCyclePost(archivedGuard);
  const response = await post(
    new Request("http://localhost/api/admin/66/billing-cycles", { method: "POST" }),
    { params: Promise.resolve({ cohort: "66" }) }
  );

  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /ปิดการใช้งานแล้ว/);
});

test("archived cohorts reject manual due-cycle runs with 409", async () => {
  const post = createRunDueCyclesPost(archivedGuard);
  const response = await post(
    new Request("http://localhost/api/admin/66/billing-cycles/run-due", { method: "POST" }),
    { params: Promise.resolve({ cohort: "66" }) }
  );

  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /ปิดการใช้งานแล้ว/);
});

test("cohort settings route rejects system settings fields", () => {
  // The route authorizes before parsing, so the boundary is checked on its pure predicate.
  assert.equal(hasSystemSettingsFields({ ocrEnabled: true }), true);
  assert.equal(hasSystemSettingsFields({ currentAcademicYear: 2570 }), true);
  assert.equal(hasSystemSettingsFields({ promptPayId: "0812345678" }), false);
});
