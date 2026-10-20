import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import type { Session } from "next-auth";
import { assertCohortAdminAccess } from "@/lib/auth/cohort-authorization";
import type { CohortView } from "@/lib/cohorts";
import { canAccessReceiptForCohort, canAccessSlipForCohort } from "@/lib/auth/cohort-access";
import { AuthorizationError } from "@/lib/auth/authorization-error";

const cohortAId = new mongoose.Types.ObjectId();
const cohortBId = new mongoose.Types.ObjectId();
const cohortA = { _id: cohortAId } as CohortView;
const cohortB = { _id: cohortBId } as CohortView;

function user(overrides: Partial<Session["user"]> = {}): Session["user"] {
  return {
    id: "member-id",
    role: "member",
    isSuperAdmin: false,
    isGroupAdmin: false,
    groupId: null,
    status: "active",
    studentRecordId: null,
    ...overrides,
  };
}

test("cohort admins can administer their own cohort and get indistinguishable 404 elsewhere", () => {
  const admin = user({ isGroupAdmin: true, groupId: String(cohortAId) });
  assert.doesNotThrow(() => assertCohortAdminAccess(admin, cohortA));
  assert.throws(() => assertCohortAdminAccess(admin, cohortB), (error: unknown) =>
    error instanceof AuthorizationError && error.status === 404
  );
});

test("active super admins can administer any cohort; inactive users cannot", () => {
  assert.doesNotThrow(() => assertCohortAdminAccess(user({ isSuperAdmin: true }), cohortA));
  assert.doesNotThrow(() => assertCohortAdminAccess(user({ isSuperAdmin: true }), cohortB));
  assert.throws(() => assertCohortAdminAccess(user({ isSuperAdmin: true, status: "disabled" }), cohortA), (error: unknown) =>
    error instanceof AuthorizationError && error.status === 404
  );
});

test("slips and receipts from a different cohort remain private", () => {
  const memberA = user({ id: "owner-a", groupId: String(cohortAId) });
  const adminA = user({ id: "admin-a", isGroupAdmin: true, groupId: String(cohortAId) });
  assert.equal(canAccessSlipForCohort(memberA, "owner-a", String(cohortAId)), true);
  assert.equal(canAccessSlipForCohort(memberA, "owner-b", String(cohortBId)), false);
  assert.equal(canAccessSlipForCohort(adminA, "owner-b", String(cohortBId)), false);
  assert.equal(canAccessReceiptForCohort(memberA, String(cohortBId)), false);
  assert.equal(canAccessReceiptForCohort(adminA, String(cohortBId)), false);
});
