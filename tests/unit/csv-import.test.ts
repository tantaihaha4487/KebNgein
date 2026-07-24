import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { validateCsvImport } from "@/lib/validation/csv-import";

const VALID_ID_1 = "65010012345";
const VALID_ID_2 = "65010012346";

describe("CSV student import validation", () => {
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
