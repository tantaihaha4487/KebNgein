import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { AuditLogModel, CollectionModel, NotificationJobModel, PaymentModel } from "@/lib/db/models";
import { ensureTestCohort } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

const COHORT_CODE = "65";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test.describe("QA: cohort-admin dashboard navigation", () => {
  test("opens dashboard actions, work queue destinations, PromptPay settings, and progress details", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const adminEmail = `e2e-qa-dashboard-navigation-${randomUUID()}@ubu.ac.th`;
    const groupId = new mongoose.Types.ObjectId(await ensureTestCohort(COHORT_CODE));
    const collectionTitle = `E2E dashboard progress ${randomUUID()}`;
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: collectionTitle,
      reason: "รายการสำหรับตรวจลิงก์ความคืบหน้าแดชบอร์ด",
      amountPerMemberSatang: 10_000,
      // An old due date sorts this disposable row before any unrelated active rows,
      // keeping the progress link within the dashboard's eight-row limit.
      dueDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [],
    });

    const dashboardUrl = `/admin/${COHORT_CODE}`;
    const main = page.locator("main");

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E Dashboard Navigation Admin",
        isGroupAdmin: true,
        cohortCode: COHORT_CODE,
        status: "active",
      });

      await page.goto(dashboardUrl, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible();

      const createCollectionLink = main.getByRole("link", { name: "สร้างรายการเก็บเงิน", exact: true });
      await expect(createCollectionLink).toHaveAttribute("href", `${dashboardUrl}/collections/new`);
      await createCollectionLink.click();
      await expect(page).toHaveURL(new RegExp(`${dashboardUrl}/collections/new/?$`));
      await expect(page.getByRole("heading", { name: "สร้างรายการเก็บเงิน", level: 1 })).toBeVisible();

      await page.goto(dashboardUrl, { waitUntil: "commit" });
      const billingCyclesLink = main.getByRole("link", { name: "รอบเก็บเงินประจำ", exact: true });
      await expect(billingCyclesLink).toHaveAttribute("href", `${dashboardUrl}/collections#billing-cycles`);
      await billingCyclesLink.click();
      await expect(page).toHaveURL(new RegExp(`${dashboardUrl}/collections#billing-cycles$`));
      await expect(page.getByRole("heading", { name: "รายการเก็บเงิน", level: 1 })).toBeVisible();
      await expect(page.locator("#billing-cycles")).toBeVisible();

      const workQueueDestinations = [
        {
          label: "สลิปรอตรวจสอบ",
          href: `${dashboardUrl}/payments?status=pending_review`,
          heading: "ตรวจสอบสลิป",
        },
        {
          label: "แจ้งเตือนล้มเหลว",
          href: `${dashboardUrl}/notifications?status=failed`,
          heading: "บันทึกการแจ้งเตือน",
        },
        {
          label: "ยอดคงเหลือไม่ตรงกับประวัติ",
          href: `${dashboardUrl}/members`,
          heading: "สมาชิก",
        },
      ];

      for (const destination of workQueueDestinations) {
        await page.goto(dashboardUrl, { waitUntil: "commit" });
        await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible();
        const link = main.getByRole("link", { name: new RegExp(escapeRegExp(destination.label)) });
        await expect(link).toHaveCount(1);
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute("href", destination.href);
        await link.click();
        await expect(page).toHaveURL(new RegExp(`${destination.href.replaceAll("/", "\\/").replace("?", "\\?")}$`));
        await expect(page.getByRole("heading", { name: destination.heading, level: 1 })).toBeVisible();
      }

      await page.goto(dashboardUrl, { waitUntil: "commit" });
      const promptPayLink = main.getByRole("link", { name: "ตั้งค่าช่องทางรับเงิน", exact: true });
      await expect(promptPayLink).toHaveCount(1);
      await expect(promptPayLink).toBeVisible();
      await expect(promptPayLink).toHaveAttribute("href", `${dashboardUrl}/settings#settings-promptpay`);
      await promptPayLink.click();
      await expect(page).toHaveURL(new RegExp(`${dashboardUrl}/settings#settings-promptpay$`));
      await expect(page.getByRole("heading", { name: "ตั้งค่ารุ่น", level: 1 })).toBeVisible();
      await expect(page.locator("#settings-promptpay")).toBeVisible();

      await page.goto(dashboardUrl, { waitUntil: "networkidle" });
      const chartToggle = page.locator("button[aria-controls='admin-dashboard-charts']");
      if (await chartToggle.isVisible()) {
        await expect(chartToggle).toHaveAttribute("aria-expanded", "false");
        await chartToggle.click();
        await expect(chartToggle).toHaveAttribute("aria-expanded", "true");
      } else {
        await expect(chartToggle).toBeHidden();
      }
      const charts = page.locator("#admin-dashboard-charts");
      await expect(charts).toBeVisible();
      const progressLink = charts.getByRole("link", { name: new RegExp(escapeRegExp(collectionTitle)) });
      await expect(progressLink).toBeVisible();
      await progressLink.click();
      await expect(page).toHaveURL(new RegExp(`${dashboardUrl}/collections/${collection._id}$`));
      await expect(page.getByRole("heading", { name: collectionTitle, level: 1 })).toBeVisible();
    } finally {
      await NotificationJobModel.deleteMany({ collectionId: collection._id });
      await PaymentModel.deleteMany({ collectionId: collection._id, groupId });
      await AuditLogModel.deleteMany({ entityId: collection._id });
      await CollectionModel.deleteOne({ _id: collection._id, groupId });
      await deleteMockUser(adminEmail);
    }
  });
});
