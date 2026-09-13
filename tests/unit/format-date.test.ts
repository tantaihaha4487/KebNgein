import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate, formatDateTime } from "@/lib/format-date";

test("formatDate keeps a date-only Bangkok entry free of an invented time", () => {
  const occurredOn = new Date("2026-07-01T00:00:00.000Z");

  assert.equal(formatDate(occurredOn), "1 ก.ค. 2569");
  assert.equal(formatDateTime(occurredOn), "1 ก.ค. 2569 07:00");
});
