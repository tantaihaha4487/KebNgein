import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect, type Request } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import {
  AppSettingsModel,
  APP_SETTINGS_ID,
  AuditLogModel,
  CollectionModel,
  NotificationJobModel,
  NotificationLogModel,
  PaymentModel,
} from "@/lib/db/models";

registerTestCohortReservationCleanup();

test.describe("cohort admin notifications", () => {
  test("status filters navigate to the matching cohort-scoped queue", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const adminEmail = `e2e-qa-notifications-filter-${randomUUID()}@ubu.ac.th`;
    const token = randomUUID();
    const jobs = await NotificationJobModel.insertMany([
      {
        groupId,
        type: "admin_slip_submitted",
        status: "queued",
        recipientEmail: `e2e-qa-notification-queued-${token}@example.test`,
      },
      {
        groupId,
        type: "admin_slip_submitted",
        status: "sent",
        recipientEmail: `e2e-qa-notification-sent-${token}@example.test`,
      },
      {
        groupId,
        type: "admin_slip_submitted",
        status: "failed",
        recipientEmail: `e2e-qa-notification-failed-${token}@example.test`,
      },
      {
        groupId,
        type: "admin_slip_submitted",
        status: "cancelled",
        recipientEmail: `e2e-qa-notification-cancelled-${token}@example.test`,
      },
    ]);

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E QA Notification Filter Admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/notifications`);

      const filters = page.getByRole("navigation", { name: "ตัวกรองสถานะการแจ้งเตือน" });
      const panel = page.getByRole("region", { name: /^รายการแจ้งเตือน/ });
      const visibleRecipient = (email: string) => panel.locator(`[aria-label="${email}"]:visible`);
      await expect(filters.getByRole("link", { name: "ทั้งหมด", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(panel.getByRole("heading", { name: "รายการแจ้งเตือน (4)" })).toBeVisible();

      const filterCases = [
        { value: "queued", label: "รอคิว", recipient: `e2e-qa-notification-queued-${token}@example.test` },
        { value: "sent", label: "ส่งแล้ว", recipient: `e2e-qa-notification-sent-${token}@example.test` },
        { value: "failed", label: "ล้มเหลว", recipient: `e2e-qa-notification-failed-${token}@example.test` },
        { value: "cancelled", label: "ยกเลิก", recipient: `e2e-qa-notification-cancelled-${token}@example.test` },
      ];

      for (const filterCase of filterCases) {
        await filters.getByRole("link", { name: filterCase.label, exact: true }).click();
        await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/notifications\\?status=${filterCase.value}$`));
        await expect(filters.getByRole("link", { name: filterCase.label, exact: true })).toHaveAttribute("aria-current", "page");
        await expect(panel.getByRole("heading", { name: "รายการแจ้งเตือน (1)" })).toBeVisible();
        await expect(visibleRecipient(filterCase.recipient)).toHaveCount(1);
        await expect(visibleRecipient(filterCase.recipient)).toBeVisible();
        await expect(page.getByText("รายการแจ้งเตือน (4)", { exact: true })).toHaveCount(0);
      }

      await filters.getByRole("link", { name: "ทั้งหมด", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/notifications$`));
      await expect(filters.getByRole("link", { name: "ทั้งหมด", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(panel.getByRole("heading", { name: "รายการแจ้งเตือน (4)" })).toBeVisible();
      for (const job of jobs) {
        await expect(visibleRecipient(job.recipientEmail)).toHaveCount(1);
        await expect(visibleRecipient(job.recipientEmail)).toBeVisible();
      }
    } finally {
      await NotificationJobModel.deleteMany({ _id: { $in: jobs.map((job) => job._id) } });
      await NotificationLogModel.deleteMany({ notificationJobId: { $in: jobs.map((job) => job._id) } });
      await AuditLogModel.deleteMany({ groupId });
      await deleteMockUser(adminEmail);
    }
  });

  test("manual queue processing reports zero work while system email sending is disabled", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const adminEmail = `e2e-qa-notifications-process-${randomUUID()}@ubu.ac.th`;
    const recipientEmail = `e2e-qa-notification-disabled-${randomUUID()}@example.test`;
    const userId = new mongoose.Types.ObjectId();
    const studentRecordId = new mongoose.Types.ObjectId();
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E QA Notification Disabled ${randomUUID()}`,
      amountPerMemberSatang: 5000,
      dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
      status: "active",
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId,
      studentRecordId,
      originalAmountSatang: 5000,
      netAmountDueSatang: 5000,
      status: "unpaid",
    });
    const job = await NotificationJobModel.create({
      groupId,
      type: "collection_notice",
      status: "queued",
      recipientEmail,
      collectionId: collection._id,
      paymentId: payment._id,
      scheduledFor: new Date(Date.now() - 1000),
      templateData: { netAmountDueSatang: 5000 },
    });

    await connectE2eDb();
    const previousSettings = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
    await AppSettingsModel.updateOne(
      { _id: APP_SETTINGS_ID },
      { $set: { emailSendingEnabled: false } },
      { upsert: true, setDefaultsOnInsert: true },
    );

    const browserRequests: string[] = [];
    const recordUnexpectedRequest = (request: Request) => {
      const url = new URL(request.url());
      if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
        browserRequests.push(request.url());
      } else if (/\/api\/.*(?:payment|resend)/i.test(url.pathname)) {
        browserRequests.push(request.url());
      }
    };
    page.on("request", recordUnexpectedRequest);

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E QA Notification Process Admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/notifications`);
      await page.getByRole("button", { name: "ประมวลผลคิวตอนนี้" }).click();

      await expect(page).toHaveURL(new RegExp(
        `/admin/${cohort.cohortCode}/notifications\\?processed=1&claimed=0&sent=0&failed=0&cancelled=0&sendingDisabled=1$`,
      ));
      const status = page.getByRole("status");
      await expect(status).toContainText("ประมวลผล 0 รายการ — ส่งสำเร็จ 0 รายการ, ล้มเหลว 0 รายการ, ยกเลิก 0 รายการ");
      await expect(status).toContainText("ปิดส่งอีเมลอยู่ จึงยังไม่มีอีเมลออก — เปิดได้ที่ตั้งค่า");

      const unchangedJob = await NotificationJobModel.findById(job._id).lean();
      expect(unchangedJob).toMatchObject({
        status: "queued",
        attempts: 0,
        providerMessageId: null,
      });
      expect(await NotificationLogModel.countDocuments({ notificationJobId: job._id })).toBe(0);

      const unchangedPayment = await PaymentModel.findById(payment._id).lean();
      expect(unchangedPayment).toMatchObject({ status: "unpaid", paidAmountSatang: 0 });
      expect(browserRequests).toEqual([]);
    } finally {
      page.off("request", recordUnexpectedRequest);
      await NotificationLogModel.deleteMany({ notificationJobId: job._id });
      await NotificationJobModel.deleteOne({ _id: job._id });
      await PaymentModel.deleteOne({ _id: payment._id });
      await CollectionModel.deleteOne({ _id: collection._id });
      await AuditLogModel.deleteMany({ groupId });
      await deleteMockUser(adminEmail);
      if (previousSettings) {
        await AppSettingsModel.updateOne(
          { _id: APP_SETTINGS_ID },
          { $set: { emailSendingEnabled: previousSettings.emailSendingEnabled } },
        );
      } else {
        await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
      }
    }
  });
});
