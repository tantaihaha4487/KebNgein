import { expect, test } from "@playwright/test";
import {
  renderAdminSlipSubmittedEmail,
  renderCollectionNoticeEmail,
  renderCreditAvailableEmail,
  renderPaymentRejectedEmail,
} from "@/lib/email/render-notification";

test("notification emails remain readable on the project's mobile and desktop sizes without remote content", async ({ page }) => {
  // Use the production renderers with synthetic content, never dispatch an email.
  await page.route("**/*", (route) => route.abort());
  const longReference = "abc123".repeat(70);
  const paymentUrl = `https://payment.example/payments/${longReference}?q=A&B=2`;
  const collectionTitle = "ค่าใช้จ่ายกิจกรรมของกลุ่มสำหรับภาคการศึกษานี้";
  const person = { memberName: "ตัวอย่าง สมาชิก", collectionTitle };
  const urls = { paymentUrl, reviewUrl: paymentUrl };
  const template = {
    subject: "เก็บเงิน: {collectionTitle}",
    body: "สวัสดี {memberName}\nโปรดตรวจรายการ: {paymentUrl}",
  };
  const settings = { promptPayId: "ทดสอบเท่านั้น", appDisplayName: "KebNgein" };
  const examples = [
    renderCollectionNoticeEmail(
      template,
      {
        ...person,
        ...urls,
        reason: "ทดสอบอีเมล",
        dueDate: "2026-10-31T16:59:00.000Z",
        originalAmountSatang: 50000,
        balanceAppliedSatang: 5000,
        netAmountDueSatang: 45000,
        studentId: "65000000001",
      },
      settings,
      null,
    ),
    renderPaymentRejectedEmail({ ...person, ...urls, rejectionReason: `ภาพไม่ชัด ${longReference}` }),
    renderCreditAvailableEmail({
      ...person,
      ...urls,
      balanceSatang: 5000,
      openPayments: [{ collectionTitle, netAmountDueSatang: 45000 }],
    }),
    renderAdminSlipSubmittedEmail({ ...person, ...urls, submittedPaidAmountSatang: 45000 }),
  ];

  for (const { html } of examples) {
    await page.setContent(html, { waitUntil: "load" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("KebNgein", { exact: true })).toBeVisible();
    const [primaryLink, fallback] = await page.getByRole("link").all();
    await expect(primaryLink).toBeVisible();
    await expect(fallback).toHaveText(paymentUrl);
    await expect(primaryLink).toHaveAttribute("href", paymentUrl);
    await expect(fallback).toHaveAttribute("href", paymentUrl);
    expect((await primaryLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
