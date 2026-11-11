import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { AuditLogModel, NotificationJobModel, NotificationLogModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

test.describe("cohort admin notification retry", () => {
  test("requeues a failed job, records the retry audit, and leaves non-retryable jobs alone", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const adminEmail = `e2e-qa-notification-retry-${randomUUID()}@ubu.ac.th`;
    const token = randomUUID();
    const failedRecipient = `e2e-qa-notification-retryable-${token}@example.test`;
    const controlRecipient = `e2e-qa-notification-control-${token}@example.test`;
    const failedJob = await NotificationJobModel.create({
      groupId,
      type: "admin_slip_submitted",
      status: "failed",
      recipientEmail: failedRecipient,
      attempts: 3,
      maxAttempts: 3,
      lastError: "E2E provider failure",
    });
    const controlJob = await NotificationJobModel.create({
      groupId,
      type: "admin_slip_submitted",
      status: "sent",
      recipientEmail: controlRecipient,
      attempts: 3,
      maxAttempts: 3,
      providerMessageId: `e2e-provider-${token}`,
    });

    try {
      const adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E QA Notification Retry Admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/notifications`);

      const panel = page.getByRole("region", { name: /^รายการแจ้งเตือน/ });
      const visibleRecord = (recipient: string) => panel
        .locator('tbody tr:visible, [data-slot="row-card"]:visible')
        .filter({ hasText: recipient });
      const failedRecord = visibleRecord(failedRecipient);
      const controlRecord = visibleRecord(controlRecipient);

      await expect(failedRecord).toHaveCount(1);
      await expect(failedRecord.getByText("ล้มเหลว", { exact: true })).toBeVisible();
      await expect(failedRecord.getByRole("button", { name: "ลองส่งใหม่" })).toHaveCount(1);
      await expect(controlRecord).toHaveCount(1);
      await expect(controlRecord.getByText("ส่งแล้ว", { exact: true })).toBeVisible();
      await expect(controlRecord.getByRole("button", { name: "ลองส่งใหม่" })).toHaveCount(0);

      await failedRecord.getByRole("button", { name: "ลองส่งใหม่" }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/notifications$`));

      const requeuedRecord = visibleRecord(failedRecipient);
      await expect(requeuedRecord.getByText("รอคิว", { exact: true })).toBeVisible();
      await expect(requeuedRecord.getByRole("button", { name: "ลองส่งใหม่" })).toHaveCount(0);
      await expect(controlRecord.getByText("ส่งแล้ว", { exact: true })).toBeVisible();
      await page.reload();
      await expect(visibleRecord(failedRecipient).getByText("รอคิว", { exact: true })).toBeVisible();

      await connectE2eDb();
      const persisted = await NotificationJobModel.findById(failedJob._id).lean();
      expect(persisted).toMatchObject({
        status: "queued",
        attempts: 0,
        lastError: null,
        leaseExpiresAt: null,
      });
      expect(persisted?.scheduledFor).toBeInstanceOf(Date);
      expect(await NotificationLogModel.countDocuments({ notificationJobId: failedJob._id })).toBe(0);

      const retryAudit = await AuditLogModel.findOne({
        groupId,
        action: "manual_retry",
        entityType: "NotificationJob",
        entityId: failedJob._id,
      }).lean();
      expect(retryAudit).toBeTruthy();
      expect(String(retryAudit?.actorUserId)).toBe(adminId);
      expect(retryAudit?.category).toBe("notification");
      expect(retryAudit?.metadata).toMatchObject({
        type: "admin_slip_submitted",
        recipientEmail: failedRecipient,
      });
    } finally {
      await NotificationLogModel.deleteMany({ notificationJobId: { $in: [failedJob._id, controlJob._id] } });
      await NotificationJobModel.deleteMany({ _id: { $in: [failedJob._id, controlJob._id] } });
      await AuditLogModel.deleteMany({ groupId });
      await deleteMockUser(adminEmail);
    }
  });
});
