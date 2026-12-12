import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  formatPromptPayIdForDisplay,
  detectPromptPayIdType,
  isValidPromptPayId,
  maskPromptPayId,
  normalizePromptPayId,
  validatePromptPayId,
} from "@/lib/validation/promptpay-id";

describe("PromptPay ID validation", () => {
  test("normalizes dashes/spaces to digits only", () => {
    assert.equal(normalizePromptPayId("081-234-5678"), "0812345678");
    assert.equal(normalizePromptPayId("1 2345 67890 123"), "1234567890123");
  });

  test("detects mobile number (10 digits, leading 0)", () => {
    assert.equal(detectPromptPayIdType("0812345678"), "mobile");
  });

  test("detects national ID (13 digits)", () => {
    assert.equal(detectPromptPayIdType("1234567890123"), "national_id");
  });

  test("rejects wrong lengths and non-leading-zero phone-like numbers", () => {
    assert.equal(detectPromptPayIdType("12345"), null);
    assert.equal(detectPromptPayIdType("1812345678"), null); // 10 digits but no leading 0
    assert.equal(detectPromptPayIdType("12345678901234"), null); // 14 digits
  });

  test("isValidPromptPayId accepts formatted input", () => {
    assert.equal(isValidPromptPayId("081-234-5678"), true);
    assert.equal(isValidPromptPayId("1-2345-67890-12-3"), true);
    assert.equal(isValidPromptPayId("not-a-number"), false);
  });

  test("validatePromptPayId returns typed result", () => {
    const result = validatePromptPayId("0812345678");
    assert.deepEqual(result, { valid: true, value: "0812345678", type: "mobile" });

    const invalid = validatePromptPayId("abc");
    assert.equal(invalid.valid, false);
  });

  test("validatePromptPayId treats an empty value as valid-but-unset", () => {
    assert.deepEqual(validatePromptPayId(""), { valid: true, value: "", type: null });
    assert.deepEqual(validatePromptPayId("   "), { valid: true, value: "", type: null });
  });

  test("maskPromptPayId keeps first 3 and last 4 digits", () => {
    assert.equal(maskPromptPayId("0812345678"), "081•••5678");
    assert.equal(maskPromptPayId("1234567890123"), "123••••••0123");
  });

  test("maskPromptPayId fully masks very short input", () => {
    assert.equal(maskPromptPayId("12345"), "•••••");
    assert.equal(maskPromptPayId("1234567"), "•••••••");
  });

  test("formatPromptPayIdForDisplay adds dashes and leaves anything else alone", () => {
    assert.equal(formatPromptPayIdForDisplay("0812345678"), "081-234-5678");
    assert.equal(formatPromptPayIdForDisplay("1234567890123"), "1-2345-67890-12-3");
    assert.equal(formatPromptPayIdForDisplay("12345"), "12345");
  });
});
