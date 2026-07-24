import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { isValidStudentId, validateStudentId } from "@/lib/validation/student-id";

describe("student id validation", () => {
  test("accepts exactly 11 digits", () => {
    assert.equal(isValidStudentId("65010112345"), true);
  });

  test("trims surrounding whitespace before validating", () => {
    assert.equal(isValidStudentId("  65010112345  "), true);
  });

  test("rejects fewer than 11 digits", () => {
    assert.equal(isValidStudentId("6501011234"), false);
  });

  test("rejects more than 11 digits", () => {
    assert.equal(isValidStudentId("650101123456"), false);
  });

  test("rejects letters", () => {
    assert.equal(isValidStudentId("6501011234a"), false);
  });

  test("rejects symbols", () => {
    assert.equal(isValidStudentId("65010-11234"), false);
  });

  test("rejects empty string", () => {
    assert.equal(isValidStudentId(""), false);
  });

  test("validateStudentId returns the safe Thai error message", () => {
    const result = validateStudentId("abc");
    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.equal(result.error, "รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก");
    }
  });

  test("validateStudentId returns normalized value on success", () => {
    const result = validateStudentId(" 65010112345 ");
    assert.equal(result.valid, true);
    if (result.valid) {
      assert.equal(result.value, "65010112345");
    }
  });
});
