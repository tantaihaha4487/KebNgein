import assert from "node:assert/strict";
import { test } from "node:test";
import { CohortGroupModel } from "@/lib/db/models/cohort-group.model";
import {
  normalizePromptPayRecipientName,
  PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH,
} from "@/lib/validation/promptpay-recipient-name";

test("PromptPay recipient name is optional and trims surrounding whitespace", () => {
  assert.deepEqual(normalizePromptPayRecipientName(""), { valid: true, value: "" });
  assert.deepEqual(normalizePromptPayRecipientName("   "), { valid: true, value: "" });
  assert.deepEqual(normalizePromptPayRecipientName("  ร้านตัวอย่าง  "), {
    valid: true,
    value: "ร้านตัวอย่าง",
  });
});

test("PromptPay recipient name rejects non-text values and names over 100 characters", () => {
  assert.deepEqual(normalizePromptPayRecipientName(123), {
    valid: false,
    error: "ชื่อผู้รับเงินต้องเป็นข้อความ",
  });
  assert.deepEqual(normalizePromptPayRecipientName("ก".repeat(PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH + 1)), {
    valid: false,
    error: "ชื่อผู้รับเงินต้องไม่เกิน 100 ตัวอักษร",
  });
});

test("CohortGroup PromptPay recipient name defaults blank, trims, and enforces maxlength", async () => {
  const defaultCohort = new CohortGroupModel({ cohortCode: "66" });
  assert.equal(defaultCohort.settings?.promptPayRecipientName, "");

  const cohort = new CohortGroupModel({
    cohortCode: "67",
    settings: { promptPayRecipientName: "  ร้านตัวอย่าง  " },
  });
  assert.equal(cohort.settings?.promptPayRecipientName, "ร้านตัวอย่าง");

  const tooLong = new CohortGroupModel({
    cohortCode: "68",
    settings: { promptPayRecipientName: "ก".repeat(PROMPTPAY_RECIPIENT_NAME_MAX_LENGTH + 1) },
  });
  await assert.rejects(tooLong.validate(), (error: unknown) => {
    const errors = (error as { errors?: Record<string, { kind?: string }> }).errors;
    const kind = errors?.["settings.promptPayRecipientName"]?.kind;
    assert.equal(kind, "maxlength");
    return true;
  });
});
