import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  buildCsvContentDisposition,
  buildPaymentsCsv,
  DEFAULT_EXPORT_FIELD_KEYS,
  EXPORT_FIELD_DEFINITIONS,
  type PaymentExportRow,
} from "@/lib/csv/export-payments";

function makeRow(overrides: Partial<PaymentExportRow> = {}): PaymentExportRow {
  return {
    studentId: "65000000001",
    googleProfileName: "Somchai Jaidee",
    studentRecordFullName: "สมชาย ใจดี",
    email: "somchai@ubu.ac.th",
    collectionTitle: "ค่ากิจกรรม",
    originalAmountSatang: 50000,
    balanceAppliedSatang: 0,
    netAmountDueSatang: 50000,
    paidAmountSatang: 50000,
    resultingBalanceSatang: 0,
    status: "paid",
    dueDate: new Date("2026-01-31T00:00:00.000Z"),
    submittedAt: new Date("2026-01-15T00:00:00.000Z"),
    reviewedAt: new Date("2026-01-16T00:00:00.000Z"),
    reviewerName: "แอดมิน หนึ่ง",
    rejectionReason: null,
    ocrAmountSatang: null,
    ocrDateTime: null,
    ocrReferenceId: null,
    duplicateWarning: false,
    memberNote: null,
    adminReviewNote: null,
    notificationStatus: "ส่งแล้ว",
    ...overrides,
  };
}

describe("EXPORT_FIELD_DEFINITIONS", () => {
  test("default field keys are exactly the defaultSelected:true fields, in column order", () => {
    const expected = EXPORT_FIELD_DEFINITIONS.filter((f) => f.defaultSelected).map((f) => f.key);
    assert.deepEqual(DEFAULT_EXPORT_FIELD_KEYS, expected);
  });

  test("field keys are unique", () => {
    const keys = EXPORT_FIELD_DEFINITIONS.map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length);
  });
});

describe("buildPaymentsCsv", () => {
  test("header row uses Thai labels for the selected fields, in definition order regardless of selection order", () => {
    const csv = buildPaymentsCsv([], ["email", "studentId"]);
    const [header] = csv.split("\r\n");
    assert.equal(header, "รหัสนักศึกษา,อีเมล");
  });

  test("renders a data row with money fields formatted as baht", () => {
    const csv = buildPaymentsCsv([makeRow()], ["studentId", "netAmountDue"]);
    const [, row] = csv.split("\r\n");
    assert.equal(row, "65000000001,500.00");
  });

  test("marks a cancelled collection explicitly in its CSV row", () => {
    const csv = buildPaymentsCsv([makeRow({ collectionStatus: "cancelled", status: "unpaid" })], ["collectionStatus", "status"]);
    assert.equal(csv.split("\r\n")[0], "สถานะรายการ,สถานะการจ่าย");
    assert.equal(csv.split("\r\n")[1], "ยกเลิกแล้ว,ยังไม่จ่าย");
  });

  test("quotes and escapes fields containing commas or quotes (RFC4180)", () => {
    const row = makeRow({ studentRecordFullName: `สมชาย, "ใจดี"` });
    const csv = buildPaymentsCsv([row], ["studentRecordFullName"]);
    const [, dataLine] = csv.split("\r\n");
    assert.equal(dataLine, `"สมชาย, ""ใจดี"""`);
  });

  test("neutralizes formula-like text, including leading whitespace, while preserving negative money", () => {
    for (const value of ["=1+1", "+1+1", "-1+1", "@SUM(A1)", "\t=1+1", " \uFEFF=1+1"]) {
      const csv = buildPaymentsCsv([makeRow({ memberNote: value, resultingBalanceSatang: -10000 })], ["memberNote", "resultingBalance"]);
      assert.equal(csv.split("\r\n")[1], `-100.00,'${value}`);
    }
  });

  test("unknown/tampered field keys are silently ignored", () => {
    const csv = buildPaymentsCsv([makeRow()], ["studentId", "not-a-real-field"]);
    const [header] = csv.split("\r\n");
    assert.equal(header, "รหัสนักศึกษา");
  });

  test("null optional fields render as empty strings, not 'null'", () => {
    const csv = buildPaymentsCsv([makeRow({ rejectionReason: null, resultingBalanceSatang: null })], [
      "rejectionReason",
      "resultingBalance",
    ]);
    const [, row] = csv.split("\r\n");
    assert.equal(row, ",");
  });

  test("produces only a header row for an empty payment list", () => {
    const csv = buildPaymentsCsv([], ["studentId"]);
    assert.equal(csv, "รหัสนักศึกษา");
  });
});

describe("buildCsvContentDisposition", () => {
  test("a Thai title produces a header with an ASCII-only plain filename (no ByteString-illegal characters)", () => {
    const header = buildCsvContentDisposition("ค่ากิจกรรม QA Test");
    assert.doesNotMatch(header, /[^\x00-\xFF]/);
  });

  test("carries the real Thai title in an RFC 5987 filename* parameter", () => {
    const header = buildCsvContentDisposition("ค่ากิจกรรม QA Test");
    assert.match(header, /filename\*=UTF-8''.*_payments\.csv/);
    const encoded = header.match(/filename\*=UTF-8''([^;]+)/)?.[1];
    assert.equal(decodeURIComponent(encoded!), "ค่ากิจกรรม QA Test_payments.csv");
  });

  test("an all-non-ASCII title collapses to a non-empty ASCII fallback filename", () => {
    const header = buildCsvContentDisposition("ค่ากิจกรรม");
    assert.match(header, /filename="_+payments\.csv"/);
  });

  test("an empty title falls back to a generic filename", () => {
    const header = buildCsvContentDisposition("");
    assert.match(header, /filename="export_payments\.csv"/);
  });

  test("an ASCII title round-trips unchanged in the plain filename parameter", () => {
    const header = buildCsvContentDisposition("Monthly Dues");
    assert.match(header, /filename="Monthly_Dues_payments\.csv"/);
  });
});
