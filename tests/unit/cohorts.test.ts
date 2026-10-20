import assert from "node:assert/strict";
import test from "node:test";
import { computeYearLevel, deriveCohortCode, formatCohortLabel } from "@/lib/cohorts";

test("deriveCohortCode returns the first two student-id digits", () => {
  assert.equal(deriveCohortCode("66123456789"), "66");
});

test("computeYearLevel uses the stored Buddhist academic year", () => {
  assert.equal(computeYearLevel("66", 2569), 4);
  assert.equal(computeYearLevel("70", 2569), 0);
  assert.equal(computeYearLevel("60", 2569), 10);
});

test("formatCohortLabel handles regular, capped, future, and nicknamed cohorts", () => {
  assert.equal(formatCohortLabel({ cohortCode: "67" }, 2569), "รุ่น 67 · ปี 3");
  assert.equal(formatCohortLabel({ cohortCode: "60" }, 2569), "รุ่น 60 · ปี 5+");
  assert.equal(formatCohortLabel({ cohortCode: "70" }, 2569), "รุ่น 70 · ยังไม่เริ่มปี 1");
  assert.equal(formatCohortLabel({ cohortCode: "67", nickname: "  รุ่นพี่ใหญ่ " }, 2569), "รุ่น 67 · ปี 3 · รุ่นพี่ใหญ่");
});
