import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { expect, test, type BrowserContext } from "@playwright/test";
import { AuditLogModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, ensureTestCohort } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";
import { visibleRecord } from "./helpers/ui";

test.describe("QA: pending-user rejection UI", () => {
  test("rejects a pending user from the real dialog and records the reason", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(90_000);

    const token = randomUUID();
    const pendingEmail = `e2e-qa-pending-rejection-${token}@ubu.ac.th`;
    const pendingName = "E2E QA Pending Rejection";
    const adminEmail = `e2e-qa-pending-rejection-admin-${token}@ubu.ac.th`;
    const rejectionReason = `E2E QA rejection reason ${token}`;
    const cohortCode = "65";
    let pendingContext: BrowserContext | undefined;
    let pendingUserId: string | undefined;
    let adminUserId: string | undefined;

    try {
      const groupId = await ensureTestCohort(cohortCode);

      pendingContext = await browser.newContext();
      pendingUserId = await loginAs(pendingContext, {
        email: pendingEmail,
        name: pendingName,
        status: "pending",
        cohortCode,
        groupId,
      });
      adminUserId = await loginAs(context, {
        email: adminEmail,
        name: "E2E QA Pending Rejection Admin",
        isSuperAdmin: true,
        status: "active",
        cohortCode,
        groupId,
      });

      await page.goto("/admin/system/pending", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "คิวผู้ใช้รอตรวจสอบ", exact: true })).toBeVisible();

      const request = visibleRecord(page, pendingEmail);
      await expect(request).toBeVisible();
      await request.getByRole("button", { name: "ปฏิเสธคำขอ…", exact: true }).click();

      let dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: `ปฏิเสธ ${pendingName}`, exact: true })).toBeVisible();
      const reasonInput = dialog.getByLabel("เหตุผล");
      const rejectButton = dialog.getByRole("button", { name: "ยืนยันปฏิเสธ", exact: true });
      await expect(reasonInput).toBeVisible();

      const nativeRequired = (await reasonInput.getAttribute("required")) !== null;
      if (nativeRequired) {
        await rejectButton.click();
        await expect(dialog).toBeVisible();
      } else {
        await rejectButton.click();
        await expect(page).toHaveURL(/\/admin\/system\/pending\?tab=pending&error=reason-required$/);
        await expect(visibleRecord(page, pendingEmail)).toBeVisible();
      }

      const stillPending = await UserModel.findById(pendingUserId).lean();
      expect(stillPending?.status).toBe("pending");
      expect(stillPending?.rejectionReason ?? null).toBeNull();

      if (!(await dialog.isVisible())) {
        await visibleRecord(page, pendingEmail).getByRole("button", { name: "ปฏิเสธคำขอ…", exact: true }).click();
        dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
      }
      await dialog.getByLabel("เหตุผล").fill(rejectionReason);
      await dialog.getByRole("button", { name: "ยืนยันปฏิเสธ", exact: true }).click();

      await expect(page).toHaveURL(/\/admin\/system\/pending$/);
      await expect(page.getByRole("heading", { name: "คิวผู้ใช้รอตรวจสอบ", exact: true })).toBeVisible();
      await expect(visibleRecord(page, pendingEmail)).toHaveCount(0);

      const rejectedUser = await UserModel.findById(pendingUserId).lean();
      expect(rejectedUser?.status).toBe("rejected");
      expect(rejectedUser?.rejectionReason).toBe(rejectionReason);

      const rejectionAudit = await AuditLogModel.findOne({
        actorUserId: new Types.ObjectId(adminUserId),
        action: "user_rejected",
        category: "onboarding",
        entityType: "User",
        entityId: new Types.ObjectId(pendingUserId),
      }).lean();
      expect(rejectionAudit).toBeTruthy();
      expect(rejectionAudit?.metadata).toMatchObject({ reason: rejectionReason });
    } finally {
      await pendingContext?.close();

      await connectE2eDb();
      if (pendingUserId) {
        await AuditLogModel.deleteMany({
          action: "user_rejected",
          category: "onboarding",
          entityType: "User",
          entityId: new Types.ObjectId(pendingUserId),
        });
      }
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });
});
