import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import jsQR from "jsqr";
import sharp from "sharp";
import { COLLECTION_EMAIL_SAMPLE_QR } from "@/lib/email/preview-qr";
import { emailFontFaces, emailTheme, emailUxTheme } from "@/lib/email/visual-theme";
import {
  escapeHtml,
  renderAdminSlipSubmittedEmail,
  renderCollectionNoticeEmail,
  renderCollectionNoticePreview,
  renderCreditAvailableEmail,
  renderManualResendEmail,
  PROMPTPAY_QR_CID,
  renderPaymentRejectedEmail,
  renderStudentReviewEmail,
} from "@/lib/email/render-notification";

test("student review links use a valid configured web origin or omit the action", (t) => {
  for (const key of ["APP_URL", "AUTH_URL"]) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
  process.env.AUTH_URL = "https://login.example.test/api/auth";
  for (const invalid of [undefined, "", "broken", "ftp://files.example.test"]) {
    if (invalid === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = invalid;
    const result = renderStudentReviewEmail("Test", "ลองใหม่");
    const url = "https://login.example.test/onboarding/rejected";
    assert.ok(result.text.includes(url));
    assert.ok(result.html.includes(`href="${url}"`));
  }
  process.env.AUTH_URL = "javascript:invalid";
  const result = renderStudentReviewEmail("Test", null);
  assert.match(result.text, /ผ่านการตรวจแล้ว/);
  assert.doesNotMatch(result.text, /ftp:|javascript:/);
  assert.doesNotMatch(result.html, /href=/);
});

describe("escapeHtml", () => {
  test("escapes HTML-significant characters", () => {
    assert.equal(escapeHtml(`<script>alert("hi")</script> & 'quote'`), "&lt;script&gt;alert(&quot;hi&quot;)&lt;/script&gt; &amp; &#39;quote&#39;");
  });
});

describe("renderCollectionNoticeEmail", () => {
  const template = {
    subject: "เก็บเงิน: {collectionTitle} จำนวน {netAmountDue} บาท",
    body: "สวัสดี {memberName}\nยอดที่ต้องจ่าย: {netAmountDue} บาท\nจ่ายผ่าน PromptPay: {promptPayId}\nลิงก์: {paymentUrl}",
  };
  const data = {
    memberName: "สมชาย ใจดี",
    collectionTitle: "ค่ากิจกรรม",
    reason: "จัดกิจกรรม",
    dueDate: "2026-01-12T00:00:00.000Z",
    originalAmountSatang: 50000,
    balanceAppliedSatang: 0,
    netAmountDueSatang: 50000,
    studentId: "65000000001",
    paymentUrl: "https://example.com/payments/abc",
  };
  const settings = { promptPayId: "0812345678", appDisplayName: "KebNgein" };

  test("substitutes placeholders in both subject and text body", () => {
    const result = renderCollectionNoticeEmail(template, data, settings, null);
    assert.equal(result.subject, "เก็บเงิน: ค่ากิจกรรม จำนวน 500.00 บาท");
    assert.match(result.text, /ยอดที่ต้องจ่าย: 500\.00 บาท/);
    assert.match(result.text, /จ่ายผ่าน PromptPay: 0812345678/);
  });

  test("HTML body escapes user-controlled placeholder values (e.g. Google profile name)", () => {
    const maliciousData = { ...data, memberName: `<img src=x onerror=alert(1)>` };
    const result = renderCollectionNoticeEmail(template, maliciousData, settings, null);
    assert.ok(!result.html.includes("<img src=x"));
    assert.ok(result.html.includes("&lt;img"));
  });

  // Mail clients strip `data:` URI images (they render as a broken image with only the alt
  // text), so the QR must go out as an inline `cid:` attachment instead.
  test("references the QR as a cid: inline attachment when a PNG is provided", () => {
    const png = Buffer.from("fake-png-bytes");
    const result = renderCollectionNoticeEmail(template, data, settings, png);
    assert.ok(result.html.includes(`<img src="cid:${PROMPTPAY_QR_CID}"`));
    assert.ok(!result.html.includes("data:image"));
    // Renderer contract; resend-client.test.ts also checks the serialized SDK request.
    assert.deepEqual(result.attachments, [
      { filename: "promptpay-qr.png", content: png, content_type: "image/png", content_id: PROMPTPAY_QR_CID },
    ]);
  });

  test("omits the QR block and attachment when no PNG is provided", () => {
    const result = renderCollectionNoticeEmail(template, data, settings, null);
    assert.ok(!result.html.includes(`cid:${PROMPTPAY_QR_CID}`));
    assert.equal(result.attachments, undefined);
  });

  test("renders a bank-only passbook with an inline PNG and no PromptPay QR", async () => {
    const bankTemplate = {
      subject: "เก็บเงิน: {collectionTitle}",
      body: "สวัสดี {memberName}\n{paymentChannels}\n{paymentUrl}",
    };
    const result = renderCollectionNoticeEmail(
      bankTemplate,
      data,
      {
        promptPayId: "",
        bankName: "ธนาคารกสิกรไทย (KBANK)",
        bankAccountNumber: "1234567890",
        bankAccountName: "บัญชีกลางรุ่น 65",
        appDisplayName: "KebNgein",
      },
      null
    );
    assert.match(result.html, /data-keb-bank-passbook/);
    assert.match(result.html, /class="keb-passbook-bank"[^>]*bgcolor="#b3d7b7"/);
    assert.match(result.html, /<head>[\s\S]*@media[^<]*keb-passbook-bank[\s\S]*<\/head>/);
    assert.match(result.html, /<img src="cid:bank-logo-kbank"/);
    assert.doesNotMatch(result.html, /data:image|cid:promptpay-qr/);
    assert.ok(!result.html.includes("จ่ายผ่าน PromptPay:"));
    assert.equal(result.attachments?.length, 1);
    const [logo] = result.attachments!;
    assert.equal(logo.content_id, "bank-logo-kbank");
    assert.equal(logo.content_type, "image/png");
    const { format, width, height } = await sharp(logo.content).metadata();
    assert.deepEqual({ format, width, height }, { format: "png", width: 64, height: 64 });
    assert.match(result.text, /โอนเข้าบัญชีธนาคาร: ธนาคารกสิกรไทย \(KBANK\) เลขบัญชี 123-4-56789-0 ชื่อบัญชี บัญชีกลางรุ่น 65/);
    assert.ok(result.html.includes("โอนเข้าบัญชีธนาคาร"));
    assert.ok(result.html.includes("123-4-56789-0"));
    assert.ok(result.html.includes("บัญชีกลางรุ่น 65"));
  });

  test("embeds both the QR and logo for a notice with both channels", () => {
    const result = renderCollectionNoticeEmail(template, data, {
      ...settings,
      bankName: "ธนาคารกสิกรไทย (KBANK)",
      bankAccountNumber: "1234567890",
      bankAccountName: "บัญชีกลางรุ่น 65",
    }, Buffer.from("qr-png"));
    assert.deepEqual(result.attachments?.map(({ content_id }) => content_id), [
      PROMPTPAY_QR_CID,
      "bank-logo-kbank",
    ]);
    assert.equal(result.text.match(/0812345678/g)?.length, 1);
    assert.equal(result.text.match(/123-4-56789-0/g)?.length, 1);
  });

  test("omits a disabled legacy field and includes the enabled account in plain text", () => {
    const bank = {
      promptPayId: "",
      bankName: "ธนาคารไทยพาณิชย์ (SCB)",
      bankAccountNumber: "1234567890",
      bankAccountName: "บัญชีกลางรุ่น 65",
      appDisplayName: "KebNgein",
    };
    const result = renderCollectionNoticeEmail(template, data, bank, null);
    assert.doesNotMatch(result.html + result.text, /จ่ายผ่าน PromptPay:/);
    assert.match(result.text, /ธนาคารไทยพาณิชย์ \(SCB\) เลขบัญชี 123-4-56789-0 ชื่อบัญชี บัญชีกลางรุ่น 65/);
    assert.equal(result.text.match(/123-4-56789-0/g)?.length, 1);
    assert.ok(result.text.includes(data.paymentUrl));

    const customized = renderCollectionNoticeEmail(
      { ...template, body: "เลขที่ใช้ชำระ: {bankAccountNumber}\n{paymentUrl}" }, data, bank, null
    );
    assert.equal(customized.text.match(/123-4-56789-0/g)?.length, 1);
    assert.match(customized.text, /ธนาคารไทยพาณิชย์ \(SCB\)/);
    assert.match(customized.text, /บัญชีกลางรุ่น 65/);

    const paymentUrl = "https://example.com/payments/a1234567890b000000000000";
    const numberOnlyInLink = renderCollectionNoticeEmail(
      { ...template, body: "{paymentUrl}" }, { ...data, paymentUrl }, bank, null
    );
    assert.ok(numberOnlyInLink.text.includes(paymentUrl));
    assert.match(numberOnlyInLink.text, /เลขบัญชี 123-4-56789-0/);
  });

  test("redacts only known disabled destinations pasted in custom copy", () => {
    const result = renderCollectionNoticeEmail(
      {
        subject: "ติดต่อ 081 234-5678 / 0123 4567-8901",
        body: "จ่ายผ่าน PromptPay: {promptPayId}\nเก็บข้อความนี้ 9999999999\nธนาคาร 0123 4567-8901\nรหัสอ้างอิง 10812345678 และ 99-081-234-5678\nติดต่อ 081‑234‑5678 และ +66 81-234-5678\n{paymentUrl}",
      },
      data,
      { ...settings, promptPayId: "" },
      Buffer.from("qr-png"),
      [{ promptPayId: "0812345678", bankAccountNumber: "012345678901" }],
    );
    assert.equal(result.subject, "ติดต่อ ช่องทางนี้ปิดอยู่ / ช่องทางนี้ปิดอยู่");
    assert.doesNotMatch(result.html + result.text, /081 234-5678|0123 4567-8901|จ่ายผ่าน PromptPay:/);
    assert.match(result.text, /เก็บข้อความนี้ 9999999999/);
    assert.match(result.text, /ธนาคาร ช่องทางนี้ปิดอยู่/);
    assert.match(result.text, /รหัสอ้างอิง 10812345678 และ 99-081-234-5678/);
    assert.match(result.text, /ติดต่อ ช่องทางนี้ปิดอยู่ และ ช่องทางนี้ปิดอยู่/);
    assert.ok(result.text.includes(data.paymentUrl));
    assert.equal(result.attachments, undefined);
  });

  test("does not leak partial bank settings or leave blank field labels", () => {
    const result = renderCollectionNoticeEmail(
      {
        subject: "โอน {bankName}",
        body: "รายละเอียด {bankAccountName} โปรดตรวจสอบก่อนโอน\nธนาคาร: {bankName}\n{bankAccountNumber}",
      },
      data,
      { ...settings, promptPayId: "", bankName: "UNCONFIGURED", bankAccountName: "UNCONFIGURED HOLDER" },
      null,
    );
    assert.equal(result.subject, "โอน ช่องทางนี้ปิดอยู่");
    assert.equal(result.text, "รายละเอียด ช่องทางนี้ปิดอยู่ โปรดตรวจสอบก่อนโอน");
    assert.doesNotMatch(result.html + result.text, /UNCONFIGURED|data-keb-bank-passbook/);
    assert.equal(result.attachments, undefined);
  });

  test("substitutes a cycle name and clears the placeholder when it does not apply", () => {
    const cycleTemplate = { subject: "แจ้งเตือน {cycleName}", body: "{cycleName}\n{paymentUrl}" };
    const recurring = renderCollectionNoticeEmail(cycleTemplate, { ...data, cycleName: "รอบประจำเดือน" }, settings, null);
    assert.equal(recurring.subject, "แจ้งเตือน รอบประจำเดือน");
    assert.match(recurring.text, /รอบประจำเดือน/);
    const urgent = renderCollectionNoticeEmail(cycleTemplate, data, settings, null);
    assert.doesNotMatch(urgent.subject + urgent.text + urgent.html, /\{cycleName\}/);
  });

  test("renders both PromptPay and bank account channels together and escapes bank fields", () => {
    const dualTemplate = {
      subject: "{collectionTitle}",
      body: "{paymentChannels}",
    };
    const result = renderCollectionNoticeEmail(
      dualTemplate,
      data,
      {
        promptPayId: "0812345678",
        bankName: "<script>alert(1)</script>",
        bankAccountNumber: "012345678901",
        bankAccountName: 'A & "B"',
        appDisplayName: "KebNgein",
      },
      Buffer.from("qr-png")
    );
    assert.ok(result.html.includes(`cid:${PROMPTPAY_QR_CID}`));
    assert.ok(result.html.includes("0812345678"));
    assert.ok(result.html.includes("0123-4567-8901"));
    assert.ok(!result.html.includes("<script>"));
    assert.ok(result.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(result.html.includes("A &amp; &quot;B&quot;"));
    assert.match(result.html, /data-keb-bank-passbook/);
    assert.match(result.html, /class="keb-passbook-bank"[^>]*bgcolor="#edf2f7"/);
    assert.equal(result.attachments?.length, 1);
  });
});

describe("collection email preview", () => {
  const template = {
    subject: "ตัวอย่าง: {collectionTitle} {bankAccountNumber}",
    body: "{paymentChannels}\n081-234-5678\n123-4-56789-0\n<script>test</script>",
  };
  const settings = {
    promptPayId: "0812345678",
    promptPayRecipientName: "บัญชีพร้อมเพย์",
    bankName: "ธนาคารตัวอย่าง",
    bankAccountNumber: "1234567890",
    bankAccountName: "ชื่อบัญชีตัวอย่าง",
    appDisplayName: "KebNgein",
  };

  test("uses the collection email design with masked identifiers and inert links", () => {
    const preview = renderCollectionNoticePreview(template, settings);
    assert.match(preview.subject, /ค่ากิจกรรมภาควิชา 123•••7890/);
    assert.match(preview.html, new RegExp(`bgcolor="${emailUxTheme.paper}"`));
    assert.match(preview.html, /ยอดที่ต้องจ่าย/);
    assert.match(preview.html, /ดูวิธีจ่ายและส่งสลิป/);
    assert.match(preview.html, /\/fonts\/noto-sans-thai\.woff2/);
    assert.match(preview.html, /<img src="data:image\/png;base64,/);
    assert.match(preview.html, /081•••5678/);
    assert.match(preview.html, /123•••7890/);
    assert.match(preview.html, /&lt;script&gt;test&lt;\/script&gt;/);
    assert.doesNotMatch(preview.html, /<script|\shref=|cid:|0812345678|081-234-5678|1234567890|123-4-56789-0/);
    assert.doesNotMatch(preview.text, /0812345678|081-234-5678|1234567890|123-4-56789-0/);
  });

  test("keeps bank transfer data when PromptPay is disabled and omits unset channels", () => {
    const editedTemplate = { subject: "ทดสอบ", body: "{paymentChannels}" };
    const bankOnly = renderCollectionNoticePreview(editedTemplate, { ...settings, promptPayId: "" });
    assert.match(bankOnly.html, /data-keb-bank-passbook/);
    assert.match(bankOnly.html, /โอนเข้าบัญชีธนาคาร/);
    assert.doesNotMatch(bankOnly.html, /081|<img /);

    const noChannels = renderCollectionNoticePreview(editedTemplate, { promptPayId: "", appDisplayName: "KebNgein" });
    assert.doesNotMatch(noChannels.html, /data-keb-bank-passbook|โอนเข้าบัญชีธนาคาร|ชำระผ่าน PromptPay|<img /);
  });

  test("masks saved and draft literal destinations after both switches are off", () => {
    const preview = renderCollectionNoticePreview(
      {
        subject: "รอบ {cycleName} +66 81‑234‑5678",
        body: "บัญชี 1234 5678-9012\nอันเดิม 987-6-54321-0\nข้อความประกอบ",
      },
      { promptPayId: "", appDisplayName: "KebNgein" },
      [
        { promptPayId: "0812345678", bankAccountNumber: "9876543210" },
        { bankAccountNumber: "123456789012" },
      ],
    );
    assert.equal(preview.subject, "รอบ รอบเดือนธันวาคม 081•••5678");
    assert.match(preview.text, /บัญชี 123•••••9012\nอันเดิม 987•••3210\nข้อความประกอบ/);
    assert.doesNotMatch(preview.subject + preview.html + preview.text, /\+66 81‑234‑5678|1234 5678-9012|987-6-54321-0|data-keb-bank-passbook|<img /);
  });

  test("ignores pasted drafts longer than any supported destination", () => {
    const preview = renderCollectionNoticePreview(
      { subject: "ทดสอบ", body: "ข้อความประกอบ" },
      { promptPayId: "", appDisplayName: "KebNgein" },
      [{ promptPayId: "0".repeat(100_000), bankAccountNumber: "9".repeat(100_000) }],
    );
    assert.equal(preview.subject, "ทดสอบ");
    assert.equal(preview.text, "ข้อความประกอบ");
  });

  test("uses the preset bank palette and logo while masking the number in preview", () => {
    const preview = renderCollectionNoticePreview({ subject: "ทดสอบ", body: "{paymentChannels}" }, {
      ...settings,
      promptPayId: "",
      bankName: "ธนาคารไทยพาณิชย์ (SCB)",
    });
    assert.match(preview.html, /data-keb-bank-passbook[\s\S]*<img src="data:image\/png;base64,/);
    assert.match(preview.html, /class="keb-passbook-bank"[^>]*bgcolor="#c4bacf"/);
    assert.match(preview.html, /class="keb-passbook-details"[^>]*bgcolor="#ebe8ea"/);
    assert.match(preview.html, /123•••7890/);
    assert.doesNotMatch(preview.html, /cid:|1234567890|123-4-56789-0/);
  });

  test("the sample QR contains inert demo text", async () => {
    const png = Buffer.from(COLLECTION_EMAIL_SAMPLE_QR.split(",")[1], "base64");
    const { data, info } = await sharp(png)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    assert.equal(decoded?.data, "KebNgein sample QR code. No payment information.");
  });
});

describe("renderManualResendEmail", () => {
  test("uses the editable collection template and inline QR exactly like the first notice", () => {
    const result = renderManualResendEmail(
      { subject: "{collectionTitle}", body: "สวัสดี {memberName} {netAmountDue}" },
      {
        memberName: "สมาชิก",
        collectionTitle: "ค่าทดสอบ",
        reason: "",
        dueDate: "2026-07-26T00:00:00.000Z",
        originalAmountSatang: 10000,
        balanceAppliedSatang: 0,
        netAmountDueSatang: 10000,
        studentId: "65000000001",
        paymentUrl: "https://example.test/payments/1",
      },
      { promptPayId: "0812345678", appDisplayName: "KebNgein" },
      Buffer.from("qr")
    );
    assert.equal(result.subject, "ค่าทดสอบ");
    assert.match(result.text, /100\.00/);
    assert.ok(result.html.includes(`cid:${PROMPTPAY_QR_CID}`));
  });
});

describe("renderPaymentRejectedEmail", () => {
  test("includes the rejection reason and payment link", () => {
    const result = renderPaymentRejectedEmail({
      memberName: "สมชาย ใจดี",
      collectionTitle: "ค่ากิจกรรม",
      rejectionReason: "ยอดโอนไม่ตรง",
      paymentUrl: "https://example.com/payments/abc",
    });
    assert.match(result.text, /ยอดโอนไม่ตรง/);
    assert.match(result.text, /https:\/\/example\.com\/payments\/abc/);
    assert.match(result.subject, /ไม่ผ่านการตรวจ/);
  });

  test("escapes the rejection reason in the HTML body", () => {
    const result = renderPaymentRejectedEmail({
      memberName: "สมชาย",
      collectionTitle: "ค่ากิจกรรม",
      rejectionReason: `<script>alert(1)</script>`,
      paymentUrl: "https://example.com/payments/abc",
    });
    assert.ok(!result.html.includes("<script>"));
  });
});

describe("renderAdminSlipSubmittedEmail", () => {
  test("includes member name, amount, and review link", () => {
    const result = renderAdminSlipSubmittedEmail({
      memberName: "สมชาย ใจดี",
      collectionTitle: "ค่ากิจกรรม",
      submittedPaidAmountSatang: 50000,
      reviewUrl: "https://example.com/admin/65/payments/abc",
    });
    assert.match(result.text, /500\.00 บาท/);
    assert.match(result.text, /https:\/\/example\.com\/admin\/65\/payments\/abc/);
  });
});

describe("branded HTML safety", () => {
  test("escapes the entire editable message, including admin-entered markup", () => {
    const result = renderCollectionNoticeEmail(
      { subject: "{collectionTitle}", body: '<script>alert(1)</script>\n{memberName}' },
      { memberName: "A & B", collectionTitle: "<กิจกรรม>", reason: "", dueDate: "2026-10-31T00:00:00Z", originalAmountSatang: 50000, balanceAppliedSatang: -10000, netAmountDueSatang: 60000, studentId: "", paymentUrl: 'https://example.com/payments/1?a=1&b="x"' },
      { promptPayId: "0812345678", appDisplayName: '<script>brand</script>' }, null
    );
    assert.ok(result.html.startsWith('<!doctype html><html lang="th">'));
    assert.ok(!result.html.includes('<script>'));
    assert.ok(result.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(result.html.includes('A &amp; B'));
    assert.ok(result.html.includes('ยอดยกมา'));
    assert.ok(result.html.includes('100.00 บาท'));
    assert.ok(result.html.includes('600.00'));
    assert.ok(result.html.includes('href="https://example.com/payments/1?a=1&amp;b=&quot;x&quot;"'));
    assert.ok(result.text.includes('<script>alert(1)</script>'));
  });

  test("does not turn unsafe payment URLs into active links", () => {
    const result = renderPaymentRejectedEmail({ memberName: "สมาชิก", collectionTitle: "รายการ", rejectionReason: "ลองใหม่", paymentUrl: 'javascript:alert(1)' });
    assert.ok(!result.html.includes('href="javascript:'));
    assert.ok(result.html.includes('ลองใหม่'));
  });
});

describe("email design system", () => {
  test("maps email colors to the live light-mode web design tokens", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const root = css.match(/:root\s*\{([^}]+)\}/)?.[1] ?? "";
    for (const [key, color] of Object.entries(emailTheme)) {
      const token = key.replace(/[A-Z]/g, (capital) => `-${capital.toLowerCase()}`);
      assert.equal(root.match(new RegExp(`--${token}:\\s*(#[0-9a-f]{6});`, "i"))?.[1].toLowerCase(), color, key);
    }
  });

  test("uses the same first-party fonts with static asset paths, or falls back safely", () => {
    const faces = emailFontFaces("https://kebngein.example/path?ignored=1");
    for (const file of ["dm-sans", "plus-jakarta-sans", "manrope", "noto-sans-thai"]) {
      assert.ok(faces.includes(`https://kebngein.example/fonts/${file}.woff2`));
      assert.equal(readFileSync(`public/fonts/${file}.woff2`).subarray(0, 4).toString(), "wOF2");
    }
    assert.equal(emailFontFaces("http://kebngein.example"), "");
    assert.equal(emailFontFaces("https://credentials@kebngein.example"), "");
    assert.equal(emailFontFaces("data:text/css,ignored"), "");
    assert.equal(emailFontFaces("not-a-url"), "");
    assert.equal(emailFontFaces(undefined), "");
  });

  test("all five outgoing variants share the wallet mark, Thai fallback and safe CTA links", () => {
    const data = {
      memberName: "แทนทัย",
      collectionTitle: "ค่ากิจกรรม",
      reason: "ตัวอย่าง",
      dueDate: "2026-01-12T00:00:00.000Z",
      originalAmountSatang: 50000,
      balanceAppliedSatang: 0,
      netAmountDueSatang: 50000,
      studentId: "65000000001",
      paymentUrl: "https://example.test/payments/123?q=A&B=2",
    };
    const template = { subject: "เก็บเงิน: {collectionTitle}", body: "สวัสดี {memberName}" };
    const settings = { promptPayId: "0000", appDisplayName: "Custom & Co" };
    const examples = [
      renderCollectionNoticeEmail(template, data, settings, null),
      renderManualResendEmail(template, data, settings, null),
      renderPaymentRejectedEmail({ ...data, rejectionReason: 'ส่งใหม่ <img src=x onerror="alert(1)">' }),
      renderCreditAvailableEmail({ ...data, balanceSatang: 5000, openPayments: [data] }),
      renderAdminSlipSubmittedEmail({ ...data, submittedPaidAmountSatang: 50000, reviewUrl: data.paymentUrl }),
    ];
    for (const [index, result] of examples.entries()) {
      assert.match(result.html, /bgcolor="#1e3a8a"[^>]*>฿<\/td>/);
      assert.match(result.html, /'Noto Sans Thai',Tahoma,'Leelawadee UI','Thonburi'/);
      const action = index < 4 ? emailUxTheme.action : emailTheme.primary;
      assert.match(result.html, new RegExp(`bgcolor="${action}"[^>]*mso-padding-alt:12px 16px`));
      assert.match(result.html, /max-width:600px;table-layout:fixed/);
      assert.equal(result.html.match(/href="https:\/\/example\.test\/payments\/123\?q=A&amp;B=2"/g)?.length, 2);
      assert.doesNotMatch(result.html, /<img src=x/);
    }
    assert.match(examples[0].html, /Custom &amp; Co/);
    assert.deepEqual(examples[0], examples[1]);
    assert.match(examples[3].text, /50\.00 บาท/);
    assert.match(examples[3].html, /font-family:'Manrope'/);
  });
});
