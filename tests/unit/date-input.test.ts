import assert from "node:assert/strict";
import test from "node:test";
import { formatThaiDateInputValue } from "@/components/ui/date-input";

test("formats a date-only value in Thai with a Buddhist year", () => {
  assert.equal(formatThaiDateInputValue("2026-10-21"), "วันพุธที่ 21 ตุลาคม พ.ศ. 2569");
});

test("does not display an invalid or incomplete date", () => {
  assert.equal(formatThaiDateInputValue("2026-02-30"), "");
  assert.equal(formatThaiDateInputValue("2026-2-03"), "");
});
