import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  REQUIRED_PLACEHOLDERS,
  renderEmailTemplate,
  validateEmailTemplate,
} from "@/lib/email/template";

const VALID_SUBJECT = "เก็บเงิน: {collectionTitle} จำนวน {netAmountDue} บาท";
const VALID_BODY = `สวัสดี {memberName}

มีรายการเก็บเงินใหม่: {collectionTitle}
ยอดตั้งต้น: {originalAmount} บาท
ยอดปรับจากเครดิต/ยอดค้าง: {balanceApplied} บาท
ยอดที่ต้องจ่าย: {netAmountDue} บาท
กำหนดจ่ายภายใน: {dueDate}

เหตุผล: {reason}

จ่ายผ่าน PromptPay: {promptPayId}
เปิดหน้าจ่ายเงินและอัปโหลดสลิปได้ที่: {paymentUrl}`;

describe("email template validation", () => {
  test("accepts the default template with all required placeholders", () => {
    const result = validateEmailTemplate(VALID_SUBJECT, VALID_BODY);
    assert.deepEqual(result, { valid: true });
  });

  test("rejects an unknown placeholder", () => {
    const result = validateEmailTemplate(VALID_SUBJECT, `${VALID_BODY}\n{typoField}`);
    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.ok(result.errors.some((e) => e.type === "unknown_placeholder" && e.placeholder === "typoField"));
    }
  });

  test("dropping a required placeholder from the body is not itself an error", () => {
    const bodyWithoutDueDate = VALID_BODY.replace("{dueDate}", "");
    const result = validateEmailTemplate(VALID_SUBJECT, bodyWithoutDueDate);
    assert.deepEqual(result, { valid: true });
  });

  test("accepts optional placeholders alongside required ones", () => {
    const result = validateEmailTemplate(VALID_SUBJECT, `${VALID_BODY}\n{appName} {cycleName} {studentId}`);
    assert.deepEqual(result, { valid: true });
  });

  test("all required placeholders are recognized as known", () => {
    const body = REQUIRED_PLACEHOLDERS.map((p) => `{${p}}`).join(" ");
    const result = validateEmailTemplate("subject", body);
    assert.deepEqual(result, { valid: true });
  });

  test("renderEmailTemplate substitutes sample values", () => {
    const rendered = renderEmailTemplate("{collectionTitle}", "จ่าย {netAmountDue} บาท ก่อน {dueDate}");
    assert.ok(!rendered.subject.includes("{"));
    assert.ok(!rendered.body.includes("{"));
  });

  test("renderEmailTemplate leaves unrecognized placeholders untouched", () => {
    const rendered = renderEmailTemplate("{unknownThing}", "body");
    assert.equal(rendered.subject, "{unknownThing}");
  });
});
