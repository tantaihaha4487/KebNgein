import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBahtTick, formatThaiDay, formatThaiMonth } from "@/components/charts/chart-formatters";

test("formatThaiMonth uses a Thai short month and two-digit Buddhist year", () => {
  assert.equal(formatThaiMonth("2026-10"), "ต.ค. 69");
  assert.equal(formatThaiMonth("2027-01"), "ม.ค. 70");
});

test("formatThaiDay reads full ISO timestamps as their Bangkok calendar day", () => {
  assert.equal(formatThaiDay("2026-10-20"), "20 ต.ค.");
  assert.equal(formatThaiDay("2026-11-19T17:30:00.000Z"), "20 พ.ย.");
});

test("formatBahtTick compacts satang into short baht axis labels", () => {
  assert.equal(formatBahtTick(0), "฿0");
  assert.equal(formatBahtTick(50000), "฿500");
  assert.equal(formatBahtTick(120000), "฿1.2k");
  assert.equal(formatBahtTick(-1500000), "-฿15k");
});
