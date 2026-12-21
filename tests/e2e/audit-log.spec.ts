import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { AuditLogModel } from "@/lib/db/models";
import { deleteMockUser } from "./helpers/billing";
import { ensureTestCohort, randomTestCohortCode } from "./helpers/db";
import { loginAs } from "./helpers/login";

test.describe("QA: system Audit Log", () => {
  test("Super Admin can inspect and filter immutable logs; lower roles cannot access the system view", async ({ page, context, browser }, testInfo) => {
    test.setTimeout(90_000);
    const suffix = randomUUID();
    const shortId = suffix.slice(0, 8);
    const adminEmail = `qa-${shortId}@ubu.ac.th`;
    const groupAdminEmail = `qa-cohort-${shortId}@ubu.ac.th`;
    const memberEmail = `qa-member-${shortId}@ubu.ac.th`;
    const cohortCode = randomTestCohortCode();
    const groupId = new mongoose.Types.ObjectId(await ensureTestCohort(cohortCode));
    let adminId: string | null = null;

    try {
      adminId = await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลระบบ QA",
        isSuperAdmin: true,
        status: "active",
        groupId: String(groupId),
      });
      await AuditLogModel.insertMany([
        {
          actorUserId: new mongoose.Types.ObjectId(adminId), actorEmail: adminEmail, groupId,
          category: "payment", action: "approved", entityType: "Payment", entityId: `e2e-payment-${suffix}`,
          metadata: { description: "Payment review approved in E2E fixture", amountSatang: 35_000 },
        },
        {
          actorUserId: new mongoose.Types.ObjectId(adminId), actorEmail: adminEmail, groupId,
          category: "collection", action: "updated", entityType: "Collection", entityId: `e2e-collection-${suffix}`,
          metadata: { description: "Collection updated in E2E fixture" },
        },
        {
          actorUserId: new mongoose.Types.ObjectId(adminId), actorEmail: adminEmail, groupId: null,
          category: "settings", action: "updated", entityType: "AppSettings", entityId: `e2e-system-${suffix}`,
          metadata: { description: "System setting updated in E2E fixture" },
        },
      ]);

      await page.goto("/admin/system/logs", { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "บันทึกกิจกรรมระบบ", level: 1 })).toBeVisible();
      if (testInfo.project.name === "desktop-chromium") {
        await expect(page.getByRole("link", { name: /บันทึกกิจกรรม/ })).toBeVisible();
      }
      // Scope by category and mock actor, using the responsive row/list item
      // instead of a text node that can also exist in the hidden layout.
      const row = (category: string) => page.getByRole(testInfo.project.name === "desktop-chromium" ? "row" : "listitem")
        .filter({ hasText: category }).filter({ hasText: adminEmail }).last();
      const paymentRow = row("การเงิน");
      const collectionRow = row("เรียกเก็บเงิน");
      const systemRow = row("การตั้งค่า");
      await expect(paymentRow).toBeVisible();
      await expect(collectionRow).toBeVisible();
      await expect(systemRow).toBeVisible();

      if (testInfo.project.name === "desktop-chromium") {
        await page.screenshot({ path: testInfo.outputPath("audit-log-desktop.png"), fullPage: true });
      }

      const paymentChip = page.getByRole("button", { name: "กรองตามหมวดหมู่: การเงิน" });
      await expect(paymentChip).toHaveAttribute("aria-pressed", "false");
      await paymentChip.click();
      await expect(paymentChip).toHaveAttribute("aria-pressed", "true");
      await expect(paymentRow).toBeVisible();
      await expect(collectionRow).toBeHidden();
      await expect(systemRow).toBeHidden();
      if (testInfo.project.name === "desktop-chromium") {
        await page.screenshot({ path: testInfo.outputPath("audit-log-payment-filtered.png"), fullPage: true });
      }

      const billingChip = page.getByRole("button", { name: "กรองตามหมวดหมู่: เรียกเก็บเงิน" });
      await billingChip.click();
      await expect(billingChip).toHaveAttribute("aria-pressed", "true");
      await expect(paymentRow).toBeVisible();
      await expect(collectionRow).toBeVisible();
      await expect(systemRow).toBeHidden();
      if (testInfo.project.name === "desktop-chromium") {
        await page.screenshot({ path: testInfo.outputPath("audit-log-multi-category.png"), fullPage: true });
      }

      await page.getByRole("button", { name: "ล้างตัวกรอง" }).click();
      await expect(paymentChip).toHaveAttribute("aria-pressed", "false");
      await expect(collectionRow).toBeVisible();

      const search = page.getByRole("textbox", { name: "ค้นหากิจกรรม" });
      await search.fill(`e2e-collection-${suffix}`);
      await expect(collectionRow).toBeVisible();
      await expect(paymentRow).toBeHidden();
      await search.clear();

      const cohortFilter = page.getByRole("combobox", { name: "ขอบเขตกลุ่ม" });
      await cohortFilter.selectOption(cohortCode);
      await expect(paymentRow).toBeVisible();
      await expect(systemRow).toBeHidden();
      await cohortFilter.selectOption("all");
      await cohortFilter.selectOption("system");
      await expect(paymentRow).toBeHidden();
      await expect(systemRow).toBeVisible();
      await cohortFilter.selectOption("all");

      // Scope by the unique entity id because the UI intentionally localizes
      // unknown action codes to a neutral fallback label.
      await search.fill(`e2e-payment-${suffix}`);
      await expect(paymentRow).toBeVisible();
      const detailButton = paymentRow.getByRole("button", { name: /ดูรายละเอียดกิจกรรม/ });
      await expect(detailButton).toBeVisible();
      await detailButton.click();
      const detail = page.getByRole("dialog", { name: "รายละเอียดกิจกรรม" });
      await expect(detail).toBeVisible();
      await expect(detail.getByText("อนุมัติการชำระเงิน", { exact: true })).toBeVisible();
      await expect(detail.getByText(new RegExp(`e2e-payment-${suffix}`))).toBeVisible();
      await expect(detail.getByRole("button", { name: /แก้ไข|ลบ|อนุมัติ/ })).toHaveCount(0);
      if (testInfo.project.name === "desktop-chromium") {
        await page.screenshot({ path: testInfo.outputPath("audit-log-detail.png"), fullPage: true });
      } else {
        await page.screenshot({ path: testInfo.outputPath("audit-log-mobile-detail.png"), fullPage: true });
      }

      for (const account of [
        { email: groupAdminEmail, isGroupAdmin: true },
        { email: memberEmail, isGroupAdmin: false },
      ]) {
      const restrictedContext = await browser.newContext({ baseURL: process.env.APP_URL ?? "http://localhost:3154" });
        try {
          const restrictedPage = await restrictedContext.newPage();
          await loginAs(restrictedContext, {
            email: account.email,
            name: account.isGroupAdmin ? "E2E Audit Cohort Admin" : "E2E Audit Member",
            isSuperAdmin: false,
            isGroupAdmin: account.isGroupAdmin,
            cohortCode: account.isGroupAdmin ? cohortCode : undefined,
            status: "active",
          });
          await restrictedPage.goto("/admin/system/logs", { waitUntil: "domcontentloaded" });
          await expect(restrictedPage).not.toHaveURL(/\/admin\/system\/logs/);
          await expect(restrictedPage.getByRole("link", { name: /บันทึกกิจกรรม/ })).toHaveCount(0);
          const response = await restrictedContext.request.get("/api/admin/system/logs");
          expect([401, 403]).toContain(response.status());
        } finally {
          await restrictedContext.close();
          await deleteMockUser(account.email);
        }
      }
    } finally {
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: new mongoose.Types.ObjectId(adminId) });
      await deleteMockUser(adminEmail);
    }
  });
});
