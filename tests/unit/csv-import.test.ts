import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { CSV_IMPORT_MAX_BYTES, CSV_IMPORT_MAX_ROWS, validateCsvCohortAssignments, validateCsvImport } from "@/lib/validation/csv-import";

const VALID_ID_1 = "65010012345";
const VALID_ID_2 = "65010012346";

describe("CSV student import validation", () => {
  test("rejects oversized CSV by UTF-8 bytes before parsing", () => {
    const ascii = validateCsvImport("x".repeat(CSV_IMPORT_MAX_BYTES + 1));
    const thai = validateCsvImport("ก".repeat(Math.floor(CSV_IMPORT_MAX_BYTES / 2)));
    assert.equal(ascii.ok, false);
    assert.equal(thai.ok, false);
    if (!thai.ok) assert.equal(thai.errors[0].row, 0);
  });

  test("accepts the row limit and rejects an extra row without partial results", () => {
    const rows = Array.from({ length: CSV_IMPORT_MAX_ROWS }, (_, index) => `${10000000000 + index},fixture`);
    const accepted = validateCsvImport(`studentId,fullName\n${rows.join("\n")}\n`);
    assert.equal(accepted.ok, true);
    if (accepted.ok) assert.equal(accepted.rows.length, CSV_IMPORT_MAX_ROWS);
    const rejected = validateCsvImport(`studentId,fullName\n${rows.join("\n")}\n10000100000,extra`);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.errors[0].row, 0);
  });

  test("blank lines do not hide later rows or consume the data-row limit", () => {
    const result = validateCsvImport(`studentId,fullName\n${"\n".repeat(CSV_IMPORT_MAX_ROWS + 2)}${VALID_ID_1},fixture\n`);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.rows.length, 1);
  });

  test("accepts a valid file with required columns only", () => {
    const csv = `studentId,fullName\n${VALID_ID_1},Somchai Jaidee\n${VALID_ID_2},Somsri Jaidee`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.rows.length, 2);
      assert.deepEqual(result.rows[0], {
        studentId: VALID_ID_1,
        fullName: "Somchai Jaidee",
        nickname: null,
        rosterEmail: null,
      });
    }
  });

  test("unknown cohort codes are row-level errors and reject the whole assignment set", () => {
    const parsed = validateCsvImport(`studentId,fullName\n${VALID_ID_1},Somchai\n66010012345,Somsri`);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      const errors = validateCsvCohortAssignments(parsed.rows, new Set(["65"]));
      assert.deepEqual(errors, [{ row: 3, message: "ไม่พบรุ่น 66 สำหรับรหัสนักศึกษา 66010012345" }]);
    }
  });

  test("accepts optional nickname/email columns when present", () => {
    const csv = `studentId,fullName,nickname,email\n${VALID_ID_1},Somchai Jaidee,Chai,chai@example.com`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.rows[0], {
        studentId: VALID_ID_1,
        fullName: "Somchai Jaidee",
        nickname: "Chai",
        rosterEmail: "chai@example.com",
      });
    }
  });

  test("rejects a file missing a required column", () => {
    const csv = `studentId\n${VALID_ID_1}`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.errors[0].message, /fullName/);
    }
  });

  test("rejects an unrecognized column", () => {
    const csv = `studentId,fullName,unknownColumn\n${VALID_ID_1},Somchai,x`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.errors[0].message, /unknownColumn/);
    }
  });

  test("rejects an invalid studentId format with a row-level error", () => {
    const csv = `studentId,fullName\n123,Somchai Jaidee`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors.length, 1);
      assert.equal(result.errors[0].row, 2);
    }
  });

  test("rejects an empty fullName", () => {
    const csv = `studentId,fullName\n${VALID_ID_1},`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.errors[0].message, /ชื่อ/);
    }
  });

  test("rejects duplicate studentId within the file, all-or-nothing", () => {
    const csv = `studentId,fullName\n${VALID_ID_1},Somchai\n${VALID_ID_1},Somchai Again`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors.length, 1);
      assert.equal(result.errors[0].row, 3);
    }
  });

  test("collects errors from multiple bad rows instead of stopping at the first", () => {
    const csv = `studentId,fullName\n123,\nabc,Somchai`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.errors.length, 2);
    }
  });

  test("rejects an empty file", () => {
    const result = validateCsvImport("");
    assert.equal(result.ok, false);
  });

  test("supports quoted fields containing commas", () => {
    const csv = `studentId,fullName\n${VALID_ID_1},"Jaidee, Somchai"`;
    const result = validateCsvImport(csv);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.rows[0].fullName, "Jaidee, Somchai");
    }
  });
});
