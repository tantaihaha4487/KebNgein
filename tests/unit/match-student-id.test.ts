import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { canOnboardIntoCohort, determineStudentIdOutcome } from "@/lib/onboarding/match-student-id";

describe("student ID match outcome", () => {
  test("only active cohorts can activate a matched onboarding record", () => {
    assert.equal(canOnboardIntoCohort("active"), true);
    assert.equal(canOnboardIntoCohort("archived"), false);
    assert.equal(canOnboardIntoCohort(null), false);
  });

  test("no record + regular user -> no-match", () => {
    const result = determineStudentIdOutcome({
      studentRecord: null,
      currentUserId: "u1",
      isBootstrapAdmin: false,
    });
    assert.deepEqual(result, { outcome: "no-match" });
  });

  test("no record + bootstrap admin -> bootstrap-active", () => {
    const result = determineStudentIdOutcome({
      studentRecord: null,
      currentUserId: "u1",
      isBootstrapAdmin: true,
    });
    assert.deepEqual(result, { outcome: "bootstrap-active" });
  });

  test("disabled record is treated as unavailable, same as no record", () => {
    const disabled = { id: "s1", status: "disabled" as const, linkedUserId: null };
    assert.deepEqual(
      determineStudentIdOutcome({ studentRecord: disabled, currentUserId: "u1", isBootstrapAdmin: false }),
      { outcome: "no-match" }
    );
    assert.deepEqual(
      determineStudentIdOutcome({ studentRecord: disabled, currentUserId: "u1", isBootstrapAdmin: true }),
      { outcome: "bootstrap-active" }
    );
  });

  test("available (unlinked) record -> matched", () => {
    const record = { id: "s1", status: "available" as const, linkedUserId: null };
    const result = determineStudentIdOutcome({
      studentRecord: record,
      currentUserId: "u1",
      isBootstrapAdmin: false,
    });
    assert.deepEqual(result, { outcome: "matched", studentRecordId: "s1" });
  });

  test("record already linked to a different user -> already-linked", () => {
    const record = { id: "s1", status: "linked" as const, linkedUserId: "someone-else" };
    const result = determineStudentIdOutcome({
      studentRecord: record,
      currentUserId: "u1",
      isBootstrapAdmin: false,
    });
    assert.deepEqual(result, { outcome: "already-linked" });
  });

  test("record already linked to the same user is idempotent -> matched", () => {
    const record = { id: "s1", status: "linked" as const, linkedUserId: "u1" };
    const result = determineStudentIdOutcome({
      studentRecord: record,
      currentUserId: "u1",
      isBootstrapAdmin: false,
    });
    assert.deepEqual(result, { outcome: "matched", studentRecordId: "s1" });
  });

  test("bootstrap admin who matches a record still links normally, not bootstrap-active", () => {
    const record = { id: "s1", status: "available" as const, linkedUserId: null };
    const result = determineStudentIdOutcome({
      studentRecord: record,
      currentUserId: "u1",
      isBootstrapAdmin: true,
    });
    assert.deepEqual(result, { outcome: "matched", studentRecordId: "s1" });
  });
});
