import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  escapeHtml,
  renderAdminSlipSubmittedEmail,
  renderCollectionNoticeEmail,
  renderManualResendEmail,
  PROMPTPAY_QR_CID,
  renderPaymentRejectedEmail,
} from "@/lib/email/render-notification";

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
    // snake_case on purpose: these keys are forwarded verbatim to `resend.emails.send`, whose
    // `EmailApiAttachment` is `content_type`/`content_id`. camelCase still type-checks but the
    // API drops the unknown keys, so the QR arrives with no Content-ID and the `cid:` reference
    // above resolves to a broken image. Asserting the wire names is the only thing that catches
    // that here — an earlier version of this test asserted camelCase and passed while every
    // real send was broken.
    assert.deepEqual(result.attachments, [
      { filename: "promptpay-qr.png", content: png, content_type: "image/png", content_id: PROMPTPAY_QR_CID },
    ]);
  });

  test("omits the QR block and attachment when no PNG is provided", () => {
    const result = renderCollectionNoticeEmail(template, data, settings, null);
    assert.ok(!result.html.includes("<img"));
    assert.equal(result.attachments, undefined);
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
    assert.match(result.subject, /ถูกปฏิเสธ/);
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
      reviewUrl: "https://example.com/admin/payments/abc",
    });
    assert.match(result.text, /500\.00 บาท/);
    assert.match(result.text, /https:\/\/example\.com\/admin\/payments\/abc/);
  });
});
