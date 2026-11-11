import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import mongoose from "mongoose";
import { loginAs } from "./helpers/login";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import {
  AuditLogModel,
  CohortGroupModel,
  CollectionModel,
  NotificationJobModel,
  PaymentModel,
  UserModel,
} from "@/lib/db/models";

registerTestCohortReservationCleanup();

type ManualResendFixture = {
  cohortCode: string;
  groupId: mongoose.Types.ObjectId;
  collectionId: mongoose.Types.ObjectId;
  paymentId: mongoose.Types.ObjectId;
  memberEmail: string;
  studentId: string;
  title: string;
};

async function createManualResendFixture(): Promise<ManualResendFixture> {
  const token = randomUUID();
  const cohort = await createRandomTestCohort();
  const groupId = new mongoose.Types.ObjectId(cohort.groupId);
  const studentId = randomTestStudentId(cohort.cohortCode);
  const memberEmail = `e2e-qa-resend-error-member-${token}@ubu.ac.th`;
  const memberName = `สมาชิกทดสอบส่งซ้ำ ${token.slice(0, 8)}`;
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
  await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });

  const member = await UserModel.findOne({ email: memberEmail }).lean();
  if (!member) throw new Error(`Could not create fixture member ${memberEmail}`);

  const collectionId = new mongoose.Types.ObjectId();
  const title = `E2E QA ส่งซ้ำผิดพลาด ${token}`;
  await CollectionModel.create({
    _id: collectionId,
    groupId,
    type: "urgent",
    title,
    reason: "ทดสอบการส่งแจ้งเตือนซ้ำเมื่อบริการผิดพลาด",
    amountPerMemberSatang: 10_000,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    status: "active",
    memberSnapshot: [{
      userId: member._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      studentId,
      name: memberName,
    }],
  });

  const paymentId = new mongoose.Types.ObjectId();
  await PaymentModel.create({
    _id: paymentId,
    groupId,
    collectionId,
    userId: member._id,
    studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
    originalAmountSatang: 10_000,
    netAmountDueSatang: 10_000,
    status: "unpaid",
  });

  return { cohortCode: cohort.cohortCode, groupId, collectionId, paymentId, memberEmail, studentId, title };
}

async function cleanupManualResendFixture(fixture: ManualResendFixture, adminEmail: string): Promise<void> {
  await connectE2eDb();
  await NotificationJobModel.deleteMany({ groupId: fixture.groupId });
  await AuditLogModel.deleteMany({ groupId: fixture.groupId });
  await PaymentModel.deleteOne({ _id: fixture.paymentId, groupId: fixture.groupId });
  await CollectionModel.deleteOne({ _id: fixture.collectionId, groupId: fixture.groupId });
  await deleteMockUser(fixture.memberEmail);
  await deleteMockUser(adminEmail);
  await deleteStudentRecord(fixture.studentId);
  await CohortGroupModel.deleteOne({ _id: fixture.groupId });
}

test.describe("cohort admin manual resend failures", () => {
  test("keeps the confirmation open after HTTP 500 and retries once safely", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createManualResendFixture();
    const adminEmail = `e2e-qa-resend-error-admin-${randomUUID()}@ubu.ac.th`;
    const resendPath = `/api/admin/${fixture.cohortCode}/payments/${fixture.paymentId}/resend-notice`;
    let attempts = 0;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบส่งซ้ำผิดพลาด",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${fixture.cohortCode}/payments/${fixture.paymentId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.route(`**${resendPath}`, async (route) => {
        attempts += 1;
        if (attempts === 1) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "บริการแจ้งเตือนขัดข้องชั่วคราว" }),
          });
          return;
        }
        await route.continue();
      });

      await page.getByRole("button", { name: "ส่งอีเมลแจ้งเตือนอีกครั้ง" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      const failedResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && response.url().endsWith(resendPath),
      );
      await dialog.getByRole("button", { name: "ยืนยันส่งซ้ำ" }).click();
      expect((await failedResponsePromise).status()).toBe(500);

      await expect(page.getByText("บริการแจ้งเตือนขัดข้องชั่วคราว", { exact: true })).toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: "ยืนยันส่งซ้ำ" })).toBeEnabled();
      await expect.poll(() => NotificationJobModel.countDocuments({
        groupId: fixture.groupId,
        paymentId: fixture.paymentId,
        type: "manual_resend",
      })).toBe(0);

      const retryResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && response.url().endsWith(resendPath),
      );
      await dialog.getByRole("button", { name: "ยืนยันส่งซ้ำ" }).click();
      expect((await retryResponsePromise).status()).toBe(200);
      await expect(page.getByText("เพิ่มอีเมลแจ้งเตือนเข้าคิวแล้ว", { exact: true })).toBeVisible();
      await expect(dialog).toBeHidden();
      await expect.poll(() => NotificationJobModel.countDocuments({
        groupId: fixture.groupId,
        paymentId: fixture.paymentId,
        type: "manual_resend",
      })).toBe(1);
      expect(attempts).toBe(2);
    } finally {
      await page.unroute(`**${resendPath}`);
      await cleanupManualResendFixture(fixture, adminEmail);
    }
  });

  test("keeps the confirmation open after a network failure and permits retry", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createManualResendFixture();
    const adminEmail = `e2e-qa-resend-network-admin-${randomUUID()}@ubu.ac.th`;
    const resendPath = `/api/admin/${fixture.cohortCode}/payments/${fixture.paymentId}/resend-notice`;
    let attempts = 0;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบเครือข่ายส่งซ้ำ",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${fixture.cohortCode}/payments/${fixture.paymentId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.route(`**${resendPath}`, async (route) => {
        attempts += 1;
        if (attempts === 1) {
          await route.abort("failed");
          return;
        }
        await route.continue();
      });

      await page.getByRole("button", { name: "ส่งอีเมลแจ้งเตือนอีกครั้ง" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "ยืนยันส่งซ้ำ" }).click();

      await expect(page.getByText("เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง", { exact: true })).toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: "ยืนยันส่งซ้ำ" })).toBeEnabled();
      await expect.poll(() => NotificationJobModel.countDocuments({
        groupId: fixture.groupId,
        paymentId: fixture.paymentId,
        type: "manual_resend",
      })).toBe(0);

      const retryResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && response.url().endsWith(resendPath),
      );
      await dialog.getByRole("button", { name: "ยืนยันส่งซ้ำ" }).click();
      expect((await retryResponsePromise).status()).toBe(200);
      await expect(page.getByText("เพิ่มอีเมลแจ้งเตือนเข้าคิวแล้ว", { exact: true })).toBeVisible();
      await expect(dialog).toBeHidden();
      await expect.poll(() => NotificationJobModel.countDocuments({
        groupId: fixture.groupId,
        paymentId: fixture.paymentId,
        type: "manual_resend",
      })).toBe(1);
      expect(attempts).toBe(2);
    } finally {
      await page.unroute(`**${resendPath}`);
      await cleanupManualResendFixture(fixture, adminEmail);
    }
  });
});
