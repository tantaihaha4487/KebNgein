import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  escapeHtml,
  renderAdminSlipSubmittedEmail,
  renderCollectionNoticeEmail,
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

  test("embeds the QR image when a data URL is provided", () => {
    const result = renderCollectionNoticeEmail(template, data, settings, "data:image/png;base64,abc123");
    assert.ok(result.html.includes('<img src="data:image/png;base64,abc123"'));
  });

  test("omits the QR block when no data URL is provided", () => {
    const result = renderCollectionNoticeEmail(template, data, settings, null);
    assert.ok(!result.html.includes("<img"));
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
