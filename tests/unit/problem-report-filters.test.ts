import assert from "node:assert/strict";
import test from "node:test";
import { adminReportsPath, reportReference } from "@/lib/problem-reports/contract";
import { parseSystemReportQuery, reportIdFromReference, systemReportQueueHref } from "@/lib/problem-reports/system-filters";

const id = "0123456789abcdef12345678";

test("the queue accepts full references and raw IDs regardless of case", () => {
  for (const input of [id, id.toUpperCase(), reportReference(id), ` kn-${id} `]) {
    assert.equal(reportIdFromReference(input), id);
  }
  for (const input of ["", "KN-", id.slice(0, -1), `KN-${id}a`, `KN-[${id}]`, `XX-${id}`]) {
    assert.equal(reportIdFromReference(input), null);
  }
});

test("queue query normalizes defaults without converting malformed constraints into valid IDs", () => {
  assert.deepEqual(parseSystemReportQuery({}), {
    filters: { status: "all", cohort: "", reference: "" },
    page: 1,
  });
  assert.deepEqual(parseSystemReportQuery({ status: "open", cohort: " 68 ", reference: " abcd ", page: "2" }), {
    filters: { status: "open", cohort: "68", reference: "abcd" },
    page: 2,
  });
  const { filters, page } = parseSystemReportQuery({ status: ["open"], cohort: "6884", reference: id + "a".repeat(128), page: "0" });
  assert.equal(filters.status, "all");
  assert.notEqual(filters.cohort, "68");
  assert.equal(reportIdFromReference(filters.reference), null);
  assert.equal(page, 1);
});

test("queue URL preserves combined filters through pagination and resets page on filter changes", () => {
  const filters = { status: "new", cohort: "68", reference: reportReference(id) } as const;
  const href = new URL(systemReportQueueHref(filters, 2), "http://localhost.test");
  assert.equal(href.pathname, adminReportsPath);
  assert.deepEqual(Object.fromEntries(href.searchParams), { ...filters, page: "2" });
  const first = new URL(systemReportQueueHref({ ...filters, status: "resolved" }), "http://localhost.test");
  assert.deepEqual(Object.fromEntries(first.searchParams), { ...filters, status: "resolved" });
  assert.equal(systemReportQueueHref({ status: "all", cohort: "", reference: "" }), `${adminReportsPath}?status=all`);
});
