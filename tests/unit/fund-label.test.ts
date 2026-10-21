import assert from "node:assert/strict";
import test from "node:test";
import { formatCohortFundLabel } from "@/components/member/fund-label";

test("formats a cohort-specific central-fund label", () => {
  assert.equal(formatCohortFundLabel("66"), "กองกลางของรุ่น 66");
  assert.equal(formatCohortFundLabel("07"), "กองกลางของรุ่น 07");
});
