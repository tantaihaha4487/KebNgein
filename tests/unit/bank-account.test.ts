import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  formatBankAccountNumber,
  formatPaymentChannelsText,
  hasConfiguredBankAccount,
  hasConfiguredPaymentChannel,
  maskBankAccountNumber,
  normalizeBankAccountNumber,
  THAI_BANKS,
  validateBankAccountSettings,
} from "@/lib/validation/bank-account";

describe("bank account validation and formatting", () => {
  test("THAI_BANKS includes common Thai banks", () => {
    assert.ok(THAI_BANKS.includes("ธนาคารกสิกรไทย (KBANK)"));
    assert.ok(THAI_BANKS.includes("ธนาคารไทยพาณิชย์ (SCB)"));
    assert.ok(THAI_BANKS.includes("ธนาคารออมสิน (GSB)"));
  });

  test("normalizes dashes and spaces to digits only", () => {
    assert.equal(normalizeBankAccountNumber("123-4-56789-0"), "1234567890");
    assert.equal(normalizeBankAccountNumber(" 0123 4567 8901 "), "012345678901");
  });

  test("formats 10-digit and 12-digit Thai bank account numbers for display", () => {
    assert.equal(formatBankAccountNumber("1234567890"), "123-4-56789-0");
    assert.equal(formatBankAccountNumber("012345678901"), "0123-4567-8901");
    assert.equal(formatBankAccountNumber("123456789"), "123456789");
  });

  test("masks middle digits while keeping leading 3 and trailing 4", () => {
    assert.equal(maskBankAccountNumber("1234567890"), "123•••7890");
    assert.equal(maskBankAccountNumber("012-3456-78901"), "012•••••8901");
    assert.equal(maskBankAccountNumber("12345"), "•••••");
    assert.equal(maskBankAccountNumber("1234567"), "•••••••");
  });

  test("accepts completely empty bank account settings as unconfigured", () => {
    assert.deepEqual(
      validateBankAccountSettings({
        bankName: "",
        bankAccountNumber: "   ",
        bankAccountName: "",
      }),
      {
        valid: true,
        configured: false,
        value: { bankName: "", bankAccountNumber: "", bankAccountName: "" },
      }
    );
  });

  test("rejects partial bank account settings (all-or-nothing)", () => {
    const missingBank = validateBankAccountSettings({
      bankName: "",
      bankAccountNumber: "1234567890",
      bankAccountName: "บัญชีกลางรุ่น 65",
    });
    assert.equal(missingBank.valid, false);
    if (!missingBank.valid) {
      assert.ok(missingBank.fieldErrors.bankName);
    }

    const missingNumber = validateBankAccountSettings({
      bankName: "ธนาคารกสิกรไทย (KBANK)",
      bankAccountNumber: "",
      bankAccountName: "บัญชีกลางรุ่น 65",
    });
    assert.equal(missingNumber.valid, false);
    if (!missingNumber.valid) {
      assert.ok(missingNumber.fieldErrors.bankAccountNumber);
    }

    const missingName = validateBankAccountSettings({
      bankName: "ธนาคารกสิกรไทย (KBANK)",
      bankAccountNumber: "123-4-56789-0",
      bankAccountName: "  ",
    });
    assert.equal(missingName.valid, false);
    if (!missingName.valid) {
      assert.ok(missingName.fieldErrors.bankAccountName);
    }
  });

  test("enforces 9–15 digits and max length 100 for bankName and bankAccountName", () => {
    const tooShort = validateBankAccountSettings({
      bankName: "KBANK",
      bankAccountNumber: "12345678",
      bankAccountName: "Test",
    });
    assert.equal(tooShort.valid, false);

    const tooLongNumber = validateBankAccountSettings({
      bankName: "KBANK",
      bankAccountNumber: "1234567890123456",
      bankAccountName: "Test",
    });
    assert.equal(tooLongNumber.valid, false);

    const tooLongName = validateBankAccountSettings({
      bankName: "ก".repeat(101),
      bankAccountNumber: "1234567890",
      bankAccountName: "Test",
    });
    assert.equal(tooLongName.valid, false);

    const valid = validateBankAccountSettings({
      bankName: "  ธนาคารกสิกรไทย (KBANK)  ",
      bankAccountNumber: "123-4-56789-0",
      bankAccountName: "  บัญชีกลางรุ่น 65  ",
    });
    assert.deepEqual(valid, {
      valid: true,
      configured: true,
      value: {
        bankName: "ธนาคารกสิกรไทย (KBANK)",
        bankAccountNumber: "1234567890",
        bankAccountName: "บัญชีกลางรุ่น 65",
      },
    });
  });

  test("rejects malformed digits and accepts horizontally formatted account numbers", () => {
    const settings = { bankName: "KBANK", bankAccountName: "บัญชีรุ่น" };
    for (const bankAccountNumber of ["1234O567890", "123-4-56789-๐", "1234\n567890", "1234567890#"]) {
      const result = validateBankAccountSettings({ ...settings, bankAccountNumber });
      assert.equal(result.valid, false, bankAccountNumber);
      if (!result.valid) assert.ok(result.fieldErrors.bankAccountNumber);
    }
    const formatted = validateBankAccountSettings({ ...settings, bankAccountNumber: "01\u00a023\t4567-8901" });
    assert.deepEqual(formatted, {
      valid: true,
      configured: true,
      value: { ...settings, bankAccountNumber: "012345678901" },
    });
  });

  test("rejects line breaks in bank and account names", () => {
    const result = validateBankAccountSettings({
      bankName: "ธนาคาร\nตัวอย่าง",
      bankAccountNumber: "1234567890",
      bankAccountName: "บัญชี\u2028ทดสอบ",
    });
    assert.equal(result.valid, false);
    if (!result.valid) {
      assert.ok(result.fieldErrors.bankName);
      assert.ok(result.fieldErrors.bankAccountName);
    }
  });

  test("detects configured channels across PromptPay and bank account", () => {
    assert.equal(hasConfiguredBankAccount({ bankName: "", bankAccountNumber: "", bankAccountName: "" }), false);
    assert.equal(
      hasConfiguredBankAccount({
        bankName: "KBANK",
        bankAccountNumber: "1234567890",
        bankAccountName: "บัญชีรุ่น",
      }),
      true
    );
    assert.equal(hasConfiguredPaymentChannel({ promptPayId: "" }), false);
    assert.equal(hasConfiguredPaymentChannel({ promptPayId: "0812345678" }), true);
    assert.equal(
      hasConfiguredPaymentChannel({
        promptPayId: "",
        bankName: "KBANK",
        bankAccountNumber: "1234567890",
        bankAccountName: "บัญชีรุ่น",
      }),
      true
    );
  });

  test("does not advertise invalid or explicitly disabled channels", () => {
    const settings = {
      bankName: "KBANK",
      bankAccountNumber: "1234567890",
      bankAccountName: "บัญชีรุ่น",
      promptPayId: "0812345678",
    };
    assert.equal(hasConfiguredBankAccount({ ...settings, bankAccountNumber: "1234567890123456" }), false);
    assert.equal(hasConfiguredBankAccount({ ...settings, bankAccountNumber: "1234O567890" }), false);
    const disabled = { ...settings, bankTransferEnabled: false, promptPayEnabled: false };
    assert.equal(hasConfiguredPaymentChannel(disabled), false);
    assert.doesNotMatch(formatPaymentChannelsText(disabled), /0812345678|123-4-56789-0/);
  });

  test("formatPaymentChannelsText handles all 4 states and masking", () => {
    assert.equal(
      formatPaymentChannelsText({ promptPayId: "" }),
      "ยังไม่ได้ตั้งค่าช่องทางรับเงิน กรุณาติดต่อแอดมิน"
    );

    assert.equal(
      formatPaymentChannelsText({ promptPayId: "0812345678", promptPayRecipientName: "นายทดสอบ" }),
      "จ่ายผ่าน PromptPay: 0812345678 (ชื่อบัญชี นายทดสอบ)"
    );

    assert.equal(
      formatPaymentChannelsText({
        promptPayId: "",
        bankName: "ธนาคารกสิกรไทย (KBANK)",
        bankAccountNumber: "1234567890",
        bankAccountName: "บัญชีรุ่น 65",
      }),
      "โอนเข้าบัญชีธนาคาร: ธนาคารกสิกรไทย (KBANK) เลขบัญชี 123-4-56789-0 ชื่อบัญชี บัญชีรุ่น 65"
    );

    const dualMasked = formatPaymentChannelsText(
      {
        promptPayId: "0812345678",
        bankName: "ธนาคารกสิกรไทย (KBANK)",
        bankAccountNumber: "1234567890",
        bankAccountName: "บัญชีรุ่น 65",
      },
      { mask: true }
    );
    assert.match(dualMasked, /081•••5678/);
    assert.match(dualMasked, /123•••7890/);
  });
});
