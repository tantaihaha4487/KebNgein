import assert from "node:assert/strict";
import test from "node:test";
import { AUDIT_LOG_CATEGORIES } from "@/lib/constants";
import {
  AUDIT_LOG_GROUPS,
  escapeRegexLiteral,
  getAuditLogGroup,
  parseSystemLogQuery,
  sanitizeAuditMetadata,
} from "@/lib/audit/system-log-query";

test("six groups map every stored category exactly once", () => {
  const all = Object.values(AUDIT_LOG_GROUPS).flatMap((group) => [...group.categories]);
  assert.equal(all.length, AUDIT_LOG_CATEGORIES.length);
  assert.equal(new Set(all).size, AUDIT_LOG_CATEGORIES.length);
  for (const category of AUDIT_LOG_CATEGORIES) assert.ok(getAuditLogGroup(category), category);
});

test("query supports selected groups and default all scope", () => {
  const parsed = parseSystemLogQuery(new URLSearchParams("groups=finance,admin&limit=25"));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.cohort.kind, "all");
  assert.deepEqual(parsed.value.categories, ["payment", "balance", "treasury", "admin", "cohort", "auth"]);
  assert.equal(parsed.value.limit, 25);
});

test("query rejects unknown and unsafe values; caps page size", () => {
  assert.equal(parseSystemLogQuery(new URLSearchParams("groups=unknown")).ok, false);
  assert.equal(parseSystemLogQuery(new URLSearchParams("cohort=abc")).ok, false);
  assert.equal(parseSystemLogQuery(new URLSearchParams("page=0")).ok, false);
  assert.equal(parseSystemLogQuery(new URLSearchParams("unknown=1")).ok, false);
  const capped = parseSystemLogQuery(new URLSearchParams("limit=10000"));
  assert.equal(capped.ok, true);
  if (capped.ok) assert.equal(capped.value.limit, 100);
});

test("date boundaries are local Bangkok calendar dates, and reversed ranges reject", () => {
  const parsed = parseSystemLogQuery(new URLSearchParams("from=2026-12-22&to=2026-12-22"));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.value.from?.toISOString(), "2026-12-21T17:00:00.000Z");
  assert.equal(parsed.value.toExclusive?.toISOString(), "2026-12-22T17:00:00.000Z");
  assert.equal(parseSystemLogQuery(new URLSearchParams("from=2026-12-23&to=2026-12-22")).ok, false);
  assert.equal(parseSystemLogQuery(new URLSearchParams("from=2026-02-30")).ok, false);
  assert.equal(parseSystemLogQuery(new URLSearchParams("from=2026-01-01&to=2027-01-01")).ok, true);
  assert.equal(parseSystemLogQuery(new URLSearchParams("from=2026-01-01&to=2027-01-02")).ok, false);
});

test("search literal escapes regex metacharacters", () => {
  const pattern = new RegExp(escapeRegexLiteral("a.*[x]$"));
  assert.equal(pattern.test("a.*[x]$"), true);
  assert.equal(pattern.test("axy"), false);
});

test("metadata sanitizer removes credentials and bounds nesting and size", () => {
  const source = {
    amountSatang: 123,
    safe: [{ note: "ok", accessToken: "do-not-return" }],
    "privateKey": "do-not-return",
    bytes: new Uint8Array([1, 2, 3]),
  };
  const cleaned = sanitizeAuditMetadata(source) as Record<string, unknown>;
  assert.deepEqual(cleaned, { amountSatang: 123 });
});

test("metadata projection preserves reviewed report/import evidence and drops unknown or free-text fields", () => {
  const cleaned = sanitizeAuditMetadata({
    reportCategory: "payment",
    hasScreenshot: true,
    previousStatus: "new",
    status: "resolved",
    sentReply: false,
    stage: "validate_csv",
    errorCount: 2,
    arbitraryUserText: "do-not-return",
    reason: "free text may include personal data",
    nested: { something: "private" },
  }) as Record<string, unknown>;

  assert.deepEqual(cleaned, {
    reportCategory: "payment",
    hasScreenshot: true,
    previousStatus: "new",
    status: "resolved",
    sentReply: false,
    stage: "validate_csv",
    errorCount: 2,
  });
  assert.deepEqual(sanitizeAuditMetadata("arbitrary top-level string"), {});
  assert.deepEqual(sanitizeAuditMetadata(["arbitrary top-level array"]), {});
});

test("search without dates uses 366 Bangkok calendar days ending after today", () => {
  const parsed = parseSystemLogQuery(new URLSearchParams("q=needle"), new Date("2026-12-21T17:01:00Z"));
  assert.ok(parsed.ok);
  assert.equal(parsed.value.toExclusive?.toISOString(), "2026-12-22T17:00:00.000Z");
  assert.equal(parsed.value.from?.toISOString(), "2025-12-21T17:00:00.000Z");
  assert.equal(parsed.value.search, "needle");
  const all = parseSystemLogQuery(new URLSearchParams());
  assert.ok(all.ok);
  assert.equal(all.value.from, null);
  assert.equal(all.value.toExclusive, null);
});

test("either single date bounds the results to at most 366 days", () => {
  const day = 86_400_000;
  const from = parseSystemLogQuery(new URLSearchParams("from=2026-12-22"));
  const to = parseSystemLogQuery(new URLSearchParams("to=2026-12-22"));
  assert.ok(from.ok);
  assert.ok(to.ok);
  assert.ok(from.value.from && from.value.toExclusive && to.value.from && to.value.toExclusive);
  assert.equal(from.value.from.toISOString(), "2026-12-21T17:00:00.000Z");
  assert.equal(to.value.toExclusive.toISOString(), "2026-12-22T17:00:00.000Z");
  for (const dates of [from.value, to.value]) {
    assert.equal(dates.toExclusive!.getTime() - dates.from!.getTime(), 366 * day);
  }
});

test("detail projection drops free text at every level, but retains enum evidence and reviewed field names", () => {
  const text = "ข้อความส่วนตัวของผู้ใช้";
  assert.deepEqual(sanitizeAuditMetadata({ title: text, name: text, nickname: text, reason: text,
    after: { title: text, source: text, provider: text, archivedAt: text, errorCode: text, cohortCode: text },
    before: { status: "paid", provider: "slipok" }, changedFields: ["nickname", text],
    fields: ["googleProfileName", text], slipTransactionSource: "qr", slipTransactionReason: text,
    cohortCodes: ["69", text], oldAcademicYear: 2569, newAcademicYear: 2570,
  }), { before: { status: "paid", provider: "slipok" }, changedFields: ["nickname"],
    fields: ["googleProfileName"], slipTransactionSource: "qr", cohortCodes: ["69"], oldAcademicYear: 2569, newAcademicYear: 2570 });
});
