import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { AuditLogModel, CohortGroupModel } from "@/lib/db/models";
import { deleteMockUser } from "./helpers/billing";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const saveRegionName = "การบันทึกการตั้งค่ารุ่น";

test.describe("cohort settings save errors", () => {
  test("keeps a cohort setting draft after a failed save and retries through the real API", async ({ page, context }) => {
    const fixture = await createRandomTestCohort();
    const token = randomUUID().slice(0, 8);
    const email = `qa-cohort-settings-save-error-${token}@ubu.ac.th`;
    const errorMessage = `QA cohort settings save failed ${token}`;
    let adminId: string | null = null;
    let postRequests = 0;

    try {
      adminId = await loginAs(context, {
        email,
        name: "QA Cohort Settings Reset",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        groupId: fixture.groupId,
        status: "active",
      });

      await page.route(`**/api/admin/${fixture.cohortCode}/settings`, async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }

        postRequests += 1;
        if (postRequests === 1) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: errorMessage }),
          });
          return;
        }

        await route.continue();
      });

      await page.goto(`/admin/${fixture.cohortCode}/settings`);
      await expect(page.getByRole("heading", { name: "ตั้งค่ารุ่น", level: 1 })).toBeVisible();

      const dueBehavior = page.getByLabel("วันครบกำหนดเริ่มต้นของรายการด่วน");
      const saveRegion = page.getByRole("region", { name: saveRegionName });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });
      const initialValue = await dueBehavior.inputValue();
      const persistedValue = initialValue === "tomorrow" ? "today" : "tomorrow";
      const draftValue = persistedValue === "tomorrow" ? "today" : "tomorrow";

      await dueBehavior.selectOption(persistedValue);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await saveButton.click();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: errorMessage }).last()).toBeVisible();
      await expect.poll(() => postRequests).toBe(1);
      await expect(dueBehavior).toHaveValue(persistedValue);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await expect(saveButton).toBeVisible();
      await expect(saveButton).toBeEnabled();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกการตั้งค่าเรียบร้อย" })).toHaveCount(0);

      const persistedAfterFailure = await CohortGroupModel.findById(fixture.groupId, { "settings.defaultUrgentDueBehavior": 1 }).lean();
      expect(persistedAfterFailure?.settings?.defaultUrgentDueBehavior).toBe(initialValue);

      await saveButton.click();
      await expect.poll(() => postRequests).toBe(2);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกการตั้งค่าเรียบร้อย" }).last()).toBeVisible();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(0);
      await expect(dueBehavior).toHaveValue(persistedValue);

      const persistedAfterRetry = await CohortGroupModel.findById(fixture.groupId, { "settings.defaultUrgentDueBehavior": 1 }).lean();
      expect(persistedAfterRetry?.settings?.defaultUrgentDueBehavior).toBe(persistedValue);

      await dueBehavior.selectOption(draftValue);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await expect(dueBehavior).toHaveValue(draftValue);
      await page.reload();
      await expect(page.getByLabel("วันครบกำหนดเริ่มต้นของรายการด่วน")).toHaveValue(persistedValue);
    } finally {
      await connectE2eDb();
      const groupObjectId = new mongoose.Types.ObjectId(fixture.groupId);
      if (adminId) {
        await AuditLogModel.deleteMany({ actorUserId: new mongoose.Types.ObjectId(adminId) });
      }
      await deleteMockUser(email);
      await AuditLogModel.deleteMany({ groupId: groupObjectId });
      await CohortGroupModel.deleteOne({ _id: groupObjectId });
    }
  });
});
