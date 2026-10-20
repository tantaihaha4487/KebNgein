import assert from "node:assert/strict";
import test from "node:test";
import { shouldRedirectSuperAdminWithoutStudentRecord } from "@/components/member/member-route-guard";

test("cohortless super admins are refreshed to their admin home from member routes", () => {
  assert.equal(
    shouldRedirectSuperAdminWithoutStudentRecord({ isSuperAdmin: true, studentRecordId: null }),
    true
  );
  assert.equal(
    shouldRedirectSuperAdminWithoutStudentRecord({ isSuperAdmin: true, studentRecordId: "record-1" }),
    false
  );
  assert.equal(
    shouldRedirectSuperAdminWithoutStudentRecord({ isSuperAdmin: false, studentRecordId: null }),
    false
  );
});
