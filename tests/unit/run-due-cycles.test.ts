import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { addDays, buildCycleRunKey, renderCycleTitle } from "@/lib/billing/run-due-cycles";

describe("billing cycle scheduling helpers", () => {
  test("addDays advances by the given number of days", () => {
    const result = addDays(new Date("2026-01-01T08:00:00.000Z"), 30);
    assert.equal(result.toISOString(), "2026-01-31T08:00:00.000Z");
  });

  test("addDays does not mutate the input date", () => {
    const original = new Date("2026-01-01T00:00:00.000Z");
    addDays(original, 5);
    assert.equal(original.toISOString(), "2026-01-01T00:00:00.000Z");
  });

  test("buildCycleRunKey is stable for the same cycle+window and differs across windows", () => {
    const cycleId = "507f1f77bcf86cd799439011";
    const windowA = new Date("2026-01-01T08:00:00.000Z");
    const windowB = new Date("2026-02-01T08:00:00.000Z");
    assert.equal(buildCycleRunKey(cycleId, windowA), buildCycleRunKey(cycleId, windowA));
    assert.notEqual(buildCycleRunKey(cycleId, windowA), buildCycleRunKey(cycleId, windowB));
  });

  test("renderCycleTitle substitutes {date} when present", () => {
    const title = renderCycleTitle("ค่าส่วนกลาง {date}", new Date("2026-01-01T08:00:00.000Z"));
    assert.ok(!title.includes("{date}"));
    assert.ok(title.startsWith("ค่าส่วนกลาง "));
  });

  test("renderCycleTitle leaves a plain title (no placeholder) unchanged", () => {
    assert.equal(renderCycleTitle("ค่าส่วนกลางรายเดือน", new Date()), "ค่าส่วนกลางรายเดือน");
  });
});
