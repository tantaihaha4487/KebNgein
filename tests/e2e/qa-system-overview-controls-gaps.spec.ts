import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { expect, test } from "@playwright/test";
import { AuditLogModel, CohortGroupModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

async function createArchivedCohort(): Promise<{ cohortCode: string; groupId: string }> {
  const cohort = await createRandomTestCohort();
  await connectE2eDb();
  await CohortGroupModel.updateOne(
    { _id: new Types.ObjectId(cohort.groupId) },
    { $set: { status: "archived", archivedAt: new Date(), archivedBy: null } },
  );
  return cohort;
}

async function deleteArchivedCohort(groupId: string): Promise<void> {
  await connectE2eDb();
  const id = new Types.ObjectId(groupId);
  await AuditLogModel.deleteMany({ groupId: id });
  await CohortGroupModel.deleteOne({ _id: id });
}

test.describe("QA: system overview and archived-cohort controls", () => {
  test("discloses an archived cohort, opens its dashboard, and keeps the archived switcher route", async ({ page, context }) => {
    test.setTimeout(90_000);
    const cohort = await createArchivedCohort();
    const email = `e2e-qa-overview-archived-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "E2E QA Archived Overview Admin",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });

      await page.goto("/admin");
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", exact: true })).toBeVisible();

      const archivedDisclosure = page.locator("details").filter({ hasText: "รุ่นที่เก็บถาวร" });
      await expect(archivedDisclosure).toHaveCount(1);
      await expect(archivedDisclosure.locator("summary")).toContainText("รุ่นที่เก็บถาวร");
      await expect(archivedDisclosure).not.toHaveAttribute("open", "");

      await archivedDisclosure.locator("summary").click();
      const archivedLink = archivedDisclosure.locator(`a[href="/admin/${cohort.cohortCode}"]:visible`);
      await expect(archivedLink).toBeVisible();
      await expect(archivedLink).toContainText(`รุ่น ${cohort.cohortCode}`);
      await archivedLink.click();

      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/?$`));
      await expect(page.getByRole("heading", { name: "แดชบอร์ด", exact: true })).toBeVisible();
      await expect(page.getByText("รุ่นนี้ปิดการใช้งานแล้ว — สร้างรายการเรียกเงินใหม่ไม่ได้ แต่ยังตรวจสลิปและเคลียร์ยอดค้างได้", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "สร้างรายการเก็บเงิน", exact: true })).toHaveCount(0);

      const switcher = page.getByRole("button", { name: new RegExp(`รุ่น ${cohort.cohortCode}`) }).first();
      await expect(switcher).toHaveAttribute("aria-expanded", "false");
      await switcher.click();
      await expect(switcher).toHaveAttribute("aria-expanded", "true");
      const archivedOption = page.getByRole("menuitem", { name: new RegExp(`รุ่น ${cohort.cohortCode}`) });
      await expect(archivedOption).toBeVisible();
      await expect(archivedOption).toHaveAttribute("href", `/admin/${cohort.cohortCode}`);
    } finally {
      await deleteMockUser(email);
      await deleteArchivedCohort(cohort.groupId);
    }
  });

  test("labels an archived cohort in the Group-admin selector and shows its empty active-member state", async ({ page, context }) => {
    test.setTimeout(90_000);
    const cohort = await createArchivedCohort();
    const email = `e2e-qa-admins-archived-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "E2E QA Archived Admin Controls",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });

      await page.goto("/admin/system/admins");
      await expect(page.getByRole("heading", { name: "จัดการผู้ดูแล", exact: true })).toBeVisible();
      await page.getByRole("tab", { name: /แอดมินรุ่น/ }).click();

      const cohortSelect = page.getByLabel("เลือกรุ่น");
      await expect(cohortSelect).toBeVisible();
      await cohortSelect.selectOption(cohort.groupId);
      await expect(cohortSelect.locator("option:checked")).toHaveText(new RegExp(`รุ่น ${cohort.cohortCode}.*เก็บถาวร`));
      await expect(page.getByText("ไม่พบสมาชิกที่เปิดใช้งาน", { exact: true })).toBeVisible();
      await expect(page.getByRole("switch")).toHaveCount(0);
    } finally {
      await deleteMockUser(email);
      await deleteArchivedCohort(cohort.groupId);
    }
  });
});
