import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { isEligibleForCollection } from "@/lib/billing/collection-snapshot";

describe("isEligibleForCollection", () => {
  test("active linked member is eligible", () => {
    assert.equal(
      isEligibleForCollection({ status: "active", role: "member", studentRecordId: "s1" }, { includeAdminsInCollections: false }),
      true
    );
  });

  test("inactive/pending/onboarding user is not eligible", () => {
    for (const status of ["pending", "onboarding", "rejected", "disabled"] as const) {
      assert.equal(
        isEligibleForCollection({ status, role: "member", studentRecordId: "s1" }, { includeAdminsInCollections: false }),
        false
      );
    }
  });

  test("active user with no linked Student Record is not eligible (bootstrap admin case)", () => {
    assert.equal(
      isEligibleForCollection({ status: "active", role: "admin", studentRecordId: null }, { includeAdminsInCollections: true }),
      false
    );
  });

  test("admin is excluded when includeAdminsInCollections is off, even if linked", () => {
    assert.equal(
      isEligibleForCollection({ status: "active", role: "admin", studentRecordId: "s1" }, { includeAdminsInCollections: false }),
      false
    );
  });

  test("admin is included when includeAdminsInCollections is on and linked", () => {
    assert.equal(
      isEligibleForCollection({ status: "active", role: "admin", studentRecordId: "s1" }, { includeAdminsInCollections: true }),
      true
    );
  });
});
