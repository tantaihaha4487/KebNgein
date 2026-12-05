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
  const settings = {
    promptPayId: "",
    bankName: "ธนาคารกสิกรไทย (KBANK)",
    bankAccountNumber: "1234567890",
    bankAccountName: "บัญชีกลางรุ่นตัวอย่าง",
    appDisplayName: "KebNgein",
  };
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

  for (const [index, { html }] of examples.entries()) {
    await page.setContent(html, { waitUntil: "load" });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("KebNgein", { exact: true })).toBeVisible();
    const [primaryLink, fallback] = await page.getByRole("link").all();
    await expect(primaryLink).toBeVisible();
    await expect(fallback).toHaveText(paymentUrl);
    await expect(primaryLink).toHaveAttribute("href", paymentUrl);
    await expect(fallback).toHaveAttribute("href", paymentUrl);
    expect((await primaryLink.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    if (index === 0) {
      const due = page.getByText("กำหนดชำระ", { exact: false });
      const amountCard = page.getByText("ยอดที่ต้องจ่าย", { exact: true }).locator("..");
      await expect(amountCard.getByText("450.00 บาท")).toBeVisible();
      await expect(amountCard.getByText("กำหนดชำระ", { exact: false })).toBeVisible();
      await expect(due).toHaveCount(1);
      await expect(page.getByText("−50.00 บาท")).toBeVisible();
      await expect(primaryLink).toContainText("ดูวิธีจ่ายและส่งสลิป");
      const passbook = page.locator("[data-keb-bank-passbook]");
      await expect(passbook.getByText(settings.bankName, { exact: true })).toBeVisible();
      await expect(passbook.getByText("123-4-56789-0", { exact: true })).toBeVisible();
      await expect(passbook.getByText(settings.bankAccountName, { exact: true })).toBeVisible();
      await expect(passbook.locator("img")).toHaveAttribute("src", "cid:bank-logo-kbank");
      const [identity, details] = await Promise.all([
        passbook.locator(".keb-passbook-bank").boundingBox(),
        passbook.locator(".keb-passbook-details").boundingBox(),
      ]);
      expect(identity).not.toBeNull();
      expect(details).not.toBeNull();
      if (page.viewportSize()!.width <= 480) {
        expect(details!.y).toBeGreaterThan(identity!.y);
      } else {
        expect(details!.x).toBeGreaterThan(identity!.x);
      }
    } else if (index === 1) {
      await expect(page.getByRole("heading", { name: "ต้องส่งสลิปใหม่" })).toBeVisible();
      await expect(page.getByText(`รายการ: ${collectionTitle}`, { exact: true })).toBeVisible();
      const reason = page.getByText("เหตุผลที่ต้องส่งใหม่", { exact: true });
      await expect(reason).toHaveCount(1);
      const box = reason.locator("..");
      await expect(box).toHaveCSS("background-color", "rgb(254, 243, 199)");
      expect((await primaryLink.boundingBox())!.y).toBeGreaterThan((await box.boundingBox())!.y);
      await expect(primaryLink).toContainText("ส่งสลิปใหม่");
    } else if (index === 2) {
      await expect(page.getByRole("heading", { name: "เครดิตพร้อมใช้" })).toBeVisible();
      const credit = page.getByText("เครดิตที่ใช้ได้", { exact: true }).locator("..");
      await expect(credit).toHaveCSS("background-color", "rgb(240, 253, 244)");
      await expect(credit.getByText("50.00 บาท")).toBeVisible();
      await expect(credit.getByText("450.00 บาท")).toHaveCount(0);
      await expect(page.getByText("450.00 บาท")).toBeVisible();
      await expect(page.getByText("ระบบจะไม่ใช้เครดิตกับรายการที่ค้างอยู่ให้อัตโนมัติ", { exact: false })).toBeVisible();
    }
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
