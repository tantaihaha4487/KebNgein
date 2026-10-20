import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  DEPRECATED_PLACEHOLDERS,
  REQUIRED_PLACEHOLDERS,
  renderEmailTemplate,
  validateEmailTemplate,
} from "@/lib/email/template";
import { DEFAULT_EMAIL_BODY, LEGACY_DEFAULT_EMAIL_BODIES } from "@/lib/db/models/cohort-group.model";

const VALID_SUBJECT = "เก็บเงิน: {collectionTitle} จำนวน {netAmountDue} บาท";
const VALID_BODY = DEFAULT_EMAIL_BODY;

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

  test("the default body separates credit from carried debt and never uses the combined figure", () => {
    assert.ok(DEFAULT_EMAIL_BODY.includes("{creditApplied}"));
    assert.ok(DEFAULT_EMAIL_BODY.includes("{carriedDebt}"));
    assert.ok(!DEFAULT_EMAIL_BODY.includes("{balanceApplied}"));
  });

  // An admin who customised a template around {balanceApplied} must not have their sends
  // blocked by validation the moment the placeholder is retired from the offered list.
  test("deprecated placeholders still validate", () => {
    const body = DEPRECATED_PLACEHOLDERS.map((p) => `{${p}}`).join(" ");
    assert.deepEqual(validateEmailTemplate("subject", body), { valid: true });
  });

  test("every legacy default body is still a valid template", () => {
    for (const legacyBody of LEGACY_DEFAULT_EMAIL_BODIES) {
      assert.deepEqual(validateEmailTemplate(VALID_SUBJECT, legacyBody), { valid: true });
      assert.notEqual(legacyBody, DEFAULT_EMAIL_BODY);
    }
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
