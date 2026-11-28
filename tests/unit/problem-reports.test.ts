import assert from "node:assert/strict";
import test from "node:test";
import { getAdminNav } from "@/lib/admin-nav/model";
import { adminReportsPath, reportPage, reportReference } from "@/lib/problem-reports/contract";
import { createReportInput, readReportJson, updateReportInput } from "@/lib/problem-reports/input";

const paymentId = "0123456789abcdef12345678";

test("create input trims details, accepts an optional object ID, and rejects untrusted ownership fields", () => {
  assert.deepEqual(createReportInput.parse({ category: "payment", details: " test  ", paymentId }), {
    category: "payment", details: "test", paymentId,
  });
  for (const input of [
    { category: "account", details: "    " },
    { category: "other", details: "a".repeat(2001) },
    { category: "invalid", details: "text" },
    { category: "other", details: "text", paymentId: { $ne: null } },
    { category: "other", details: "text", userId: paymentId },
    { category: "other", details: "text", groupId: paymentId },
  ]) assert.equal(createReportInput.safeParse(input).success, false);
});

test("admin input requires revision and bounds plain-text replies", () => {
  assert.deepEqual(updateReportInput.parse({ status: "acknowledged", revision: 0, reply: " xyz " }), {
    status: "acknowledged", revision: 0, reply: "xyz",
  });
  for (const input of [
    { status: "resolved" }, { status: "resolved", revision: "1" },
    { status: "resolved", revision: -1 }, { status: "resolved", revision: 2.5 },
    { status: "resolved", revision: 1, reply: "a".repeat(1001) },
  ]) assert.equal(updateReportInput.safeParse(input).success, false);
});

test("report reference does not truncate and pagination rejects unknown search values", () => {
  assert.equal(reportReference(paymentId), "KN-0123456789ABCDEF12345678");
  assert.equal(reportPage("25"), 25);
  for (const value of [undefined, "0", "2abc", "-7", ["2"], "10000"]) assert.equal(reportPage(value), 1);
});

test("system queue and its badge never appear in group-admin navigation", () => {
  const system = getAdminNav({ pathname: "/admin", isSuperAdmin: true, groupAdminCohortCode: null, pendingUsers: 0, pendingSlipReviews: 0, newReports: 3 });
  assert.equal(system.flatItems.find((item) => item.href === adminReportsPath)?.badge, 3);
  const group = getAdminNav({ pathname: "/admin/69", isSuperAdmin: false, groupAdminCohortCode: "69", pendingUsers: 0, pendingSlipReviews: 0, newReports: 3 });
  assert.equal(group.flatItems.some((item) => item.href === adminReportsPath), false);
});

test("request reader limits bytes even without a Content-Length header", async () => {
  const body = JSON.stringify({ details: "ก".repeat(2000) });
  const path = "http://localhost.test";
  assert.deepEqual(await readReportJson(new Request(path, { method: "POST", body })), { details: "ก".repeat(2000) });
  assert.equal(await readReportJson(new Request(path, { method: "POST", body: JSON.stringify({ details: "ก".repeat(8000) }) })), null);
  assert.equal(await readReportJson(new Request(path, { method: "POST", body: "{" })), null);
});
