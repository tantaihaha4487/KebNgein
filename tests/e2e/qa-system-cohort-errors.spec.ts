import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { expect, test } from "@playwright/test";
import { AuditLogModel, BillingCycleModel, CohortGroupModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";
import { visibleRecord } from "./helpers/ui";

registerTestCohortReservationCleanup();

type CohortFixture = { cohortCode: string; groupId: string; owned: boolean };

/**
 * The global E2E setup always seeds cohort 65. Reuse an active cohort for the
 * duplicate-code rejection so this read-only failure case does not consume a
 * disposable two-digit code. If a focused run has no active cohort, fall back
 * to the normal isolated fixture allocator and clean that cohort below.
 */
async function activeCohortForDuplicate(): Promise<CohortFixture> {
  await connectE2eDb();
  const existing = await CohortGroupModel.findOne({ status: "active" })
    .select("_id cohortCode")
    .sort({ cohortCode: 1 })
    .lean();
  if (existing) return { cohortCode: existing.cohortCode, groupId: String(existing._id), owned: false };

  const created = await createRandomTestCohort();
  return { ...created, owned: true };
}

test.describe("QA: system cohort error states", () => {
  test.describe.configure({ mode: "serial" });

  test("rejects a duplicate cohort code without closing the create dialog", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "duplicate-code mutation is covered once on desktop");
    test.setTimeout(90_000);

    const fixture = await activeCohortForDuplicate();
    const email = `e2e-qa-system-cohort-duplicate-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "E2E Duplicate Cohort Admin",
        isSuperAdmin: true,
        cohortCode: fixture.cohortCode,
        groupId: fixture.groupId,
        status: "active",
      });
      await page.goto("/admin/system/cohorts", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "จัดการรุ่น", exact: true })).toBeVisible();

      await page.getByRole("button", { name: "สร้างรุ่น", exact: true }).first().click();
      const createDialog = page.getByRole("dialog");
      await expect(createDialog.getByRole("heading", { name: "สร้างรุ่น", exact: true })).toBeVisible();
      const createButton = createDialog.getByRole("button", { name: "สร้างรุ่น", exact: true });
      await createDialog.getByLabel("รหัสรุ่น").fill(fixture.cohortCode);
      await expect(createButton).toBeEnabled();

      const before = await CohortGroupModel.countDocuments({ cohortCode: fixture.cohortCode });
      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/cohorts") && response.request().method() === "POST",
      );
      await createButton.click();
      const response = await responsePromise;
      expect(response.status()).toBe(409);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "มีรุ่นนี้อยู่ในระบบแล้ว" }).last()).toBeVisible();
      await expect(createDialog).toBeVisible();
      await expect(createButton).toBeEnabled();
      expect(await CohortGroupModel.countDocuments({ cohortCode: fixture.cohortCode })).toBe(before);
      await expect(visibleRecord(page, new RegExp(`รุ่น ${fixture.cohortCode}`))).toBeVisible();
    } finally {
      await deleteMockUser(email);
      if (fixture.owned) {
        await connectE2eDb();
        await AuditLogModel.deleteMany({ groupId: new Types.ObjectId(fixture.groupId) });
        await CohortGroupModel.deleteOne({ _id: new Types.ObjectId(fixture.groupId) });
      }
    }
  });

  test("shows active-cycle archive warning, pauses the cycle, and keeps it paused after unarchive", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createRandomTestCohort();
    const email = `e2e-qa-system-cohort-archive-${randomUUID()}@ubu.ac.th`;
    const cycleName = `E2E active archive warning ${randomUUID()}`;
    let cycleId: Types.ObjectId | null = null;

    try {
      const adminId = await loginAs(context, {
        email,
        name: "E2E Active Cycle Archive Admin",
        isSuperAdmin: true,
        cohortCode: fixture.cohortCode,
        groupId: fixture.groupId,
        status: "active",
      });
      const cycle = await BillingCycleModel.create({
        groupId: new Types.ObjectId(fixture.groupId),
        name: cycleName,
        collectionTitleTemplate: "E2E archive warning {date}",
        amountSatang: 5_000,
        intervalDays: 30,
        startDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
        dueInDays: 7,
        active: true,
        nextRunAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        createdBy: new Types.ObjectId(adminId),
      });
      cycleId = cycle._id;

      await page.goto("/admin/system/cohorts", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "จัดการรุ่น", exact: true })).toBeVisible();
      const row = visibleRecord(page, new RegExp(`รุ่น ${fixture.cohortCode}`));
      await expect(row).toBeVisible();

      const previewResponse = page.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/system/cohorts/${fixture.groupId}`) &&
        response.request().method() === "POST" &&
        response.request().postData()?.includes("preview_archive"),
      );
      await row.getByRole("button", { name: "ปิดใช้งาน", exact: true }).click();
      expect((await previewResponse).status()).toBe(200);

      const archiveDialog = page.getByRole("alertdialog");
      await expect(archiveDialog.getByRole("heading", { name: `ปิดใช้งานรุ่น ${fixture.cohortCode}?`, exact: true })).toBeVisible();
      await expect(archiveDialog).toContainText("รอบต่อไปนี้จะหยุดทำงาน");
      await expect(archiveDialog).toContainText(cycleName);
      const archiveResponse = page.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/system/cohorts/${fixture.groupId}`) &&
        response.request().method() === "POST" &&
        response.request().postData()?.includes('"archive"'),
      );
      await archiveDialog.getByRole("button", { name: "ปิดใช้งานรุ่น", exact: true }).click();
      expect((await archiveResponse).status()).toBe(200);
      await expect(archiveDialog).toBeHidden();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกข้อมูลรุ่นแล้ว" }).last()).toBeVisible();

      const archived = await CohortGroupModel.findById(fixture.groupId).lean();
      const pausedCycle = await BillingCycleModel.findById(cycleId).lean();
      expect(archived?.status).toBe("archived");
      expect(pausedCycle?.active).toBe(false);
      expect(await AuditLogModel.exists({ groupId: new Types.ObjectId(fixture.groupId), action: "cohort_archived" })).toBeTruthy();

      const archivedSection = page.locator("details").first();
      await archivedSection.locator("summary").click();
      const archivedRow = visibleRecord(archivedSection, new RegExp(`รุ่น ${fixture.cohortCode}`));
      await expect(archivedRow).toBeVisible();
      await archivedRow.getByRole("button", { name: "เปิดใช้งาน", exact: true }).click();
      const unarchiveDialog = page.getByRole("alertdialog");
      await expect(unarchiveDialog.getByRole("heading", { name: `เปิดใช้งานรุ่น ${fixture.cohortCode}?`, exact: true })).toBeVisible();
      await expect(unarchiveDialog).toContainText("รอบเก็บเงินที่เคยหยุดจะยังคงหยุดอยู่");
      const unarchiveResponse = page.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/system/cohorts/${fixture.groupId}`) &&
        response.request().method() === "POST" &&
        response.request().postData()?.includes('"unarchive"'),
      );
      await unarchiveDialog.getByRole("button", { name: "เปิดใช้งานรุ่น", exact: true }).click();
      expect((await unarchiveResponse).status()).toBe(200);
      await expect(unarchiveDialog).toBeHidden();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกข้อมูลรุ่นแล้ว" }).last()).toBeVisible();

      const unarchived = await CohortGroupModel.findById(fixture.groupId).lean();
      const stillPausedCycle = await BillingCycleModel.findById(cycleId).lean();
      expect(unarchived?.status).toBe("active");
      expect(stillPausedCycle?.active).toBe(false);
      expect(await AuditLogModel.exists({ groupId: new Types.ObjectId(fixture.groupId), action: "cohort_unarchived" })).toBeTruthy();
    } finally {
      await connectE2eDb();
      if (cycleId) await BillingCycleModel.deleteOne({ _id: cycleId });
      await AuditLogModel.deleteMany({ groupId: new Types.ObjectId(fixture.groupId) });
      await CohortGroupModel.deleteOne({ _id: new Types.ObjectId(fixture.groupId) });
      await deleteMockUser(email);
    }
  });
});
