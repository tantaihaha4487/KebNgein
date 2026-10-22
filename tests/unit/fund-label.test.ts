import assert from "node:assert/strict";
import test from "node:test";
import { formatMemberFundLabel } from "@/components/member/fund-label";

test("uses a short central-fund label for members", () => {
  assert.equal(formatMemberFundLabel(), "เงินกองกลาง");
});
