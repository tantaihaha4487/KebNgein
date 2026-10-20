import assert from "node:assert/strict";
import test from "node:test";
import { formatCohortFundLabel } from "@/components/member/fund-label";

test("formats a cohort-specific central-fund label", () => {
  assert.equal(formatCohortFundLabel("66"), "ยอดเงินกลางรุ่น 66");
  assert.equal(formatCohortFundLabel("07"), "ยอดเงินกลางรุ่น 07");
});
