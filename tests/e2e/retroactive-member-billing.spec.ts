import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import {
  CollectionModel,
  NotificationJobModel,
  PaymentModel,
  UserModel,
} from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord } from "./helpers/student-record";

registerTestCohortReservationCleanup();

test("enable retroactive billing -> link student ID -> see bill with 0 auto emails -> notify unpaid manually", async ({
  page,
  context,
}) => {
  await connectE2eDb();

  const { cohortCode, groupId } = await createRandomTestCohort();
  const studentId = randomTestStudentId(cohortCode);
  const fullName = `E2E Retro ${randomUUID().slice(0, 6)}`;
  const collectionTitle = `E2E Retroactive Fee ${randomUUID().slice(0, 8)}`;

  await createAvailableStudentRecord({ studentId, fullName });

  const collection = await CollectionModel.create({
    groupId,
    type: "urgent",
    title: collectionTitle,
    reason: "Retroactive billing E2E test",
    amountPerMemberSatang: 7000,
    dueDate: new Date(Date.now() + 7 * 86_400_000),
    status: "active",
    memberSnapshot: [],
    paymentDestination: {
      source: "system_default",
      promptPayEnabled: false,
      promptPayId: "",
      promptPayRecipientName: "",
      bankTransferEnabled: true,
      bankName: "ธนาคารกสิกรไทย",
      bankAccountNumber: "1234567890",
      bankAccountName: "บัญชีกลางเมื่อออกบิล",
    },
  });

  // 1. Super Admin turns on email sending + retroactive billing in System Settings
  const adminEmail = `e2e-retro-admin-${randomUUID()}@ubu.ac.th`;
  await loginAs(context, {
    email: adminEmail,
    name: "E2E Retro Admin",
    status: "active",
    isSuperAdmin: true,
    cohortCode,
    groupId,
  });

  await page.goto("/admin/system/settings");
  const emailSwitch = page.getByRole("switch", { name: "เปิดการส่งอีเมล" });
  const retroSwitch = page.getByRole("switch", { name: "ออกบิลย้อนหลังเมื่อเชื่อมรหัสนักศึกษา" });
  await expect(retroSwitch).toBeVisible();

  let toggled = false;
  if ((await emailSwitch.getAttribute("aria-checked")) !== "true") {
    await emailSwitch.click();
    toggled = true;
  }
  if ((await retroSwitch.getAttribute("aria-checked")) !== "true") {
    await retroSwitch.click();
    toggled = true;
  }
  if (toggled) {
    await page.getByRole("button", { name: "บันทึกการตั้งค่า", exact: true }).click();
    await expect(page.getByText("บันทึกการตั้งค่าระบบแล้ว").first()).toBeVisible();
  }

  // 2. New member completes onboarding (PDPA + student ID link)
  const memberEmail = `e2e-retro-member-${randomUUID()}@ubu.ac.th`;
  await loginAs(context, {
    email: memberEmail,
    name: fullName,
    status: "onboarding",
    studentRecordId: null,
    cohortCode,
    groupId,
  });

  await page.goto("/onboarding");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" }).click();
  await expect(page).toHaveURL(/\/onboarding\/student-id$/);

  await page.getByLabel("รหัสนักศึกษา").fill(studentId);
  await page.getByRole("button", { name: "ถัดไป" }).click();
  await expect(page).toHaveURL(/\/dashboard/);

  // Sees the retroactive bill on /dashboard immediately
  await expect(page.getByText(collectionTitle).first()).toBeVisible();
  await expect(page.getByText("70.00").first()).toBeVisible();

  // Verify 0 automatic emails were queued
  const memberUser = await UserModel.findOne({ email: memberEmail }, { _id: 1 }).lean();
  expect(memberUser).toBeTruthy();
  const payment = await PaymentModel.findOne({
    groupId,
    collectionId: collection._id,
    userId: memberUser!._id,
  }).lean();
  expect(payment).toBeTruthy();
  expect(
    await NotificationJobModel.countDocuments({
      groupId,
      collectionId: collection._id,
      paymentId: payment!._id,
    }),
  ).toBe(0);

  await page.goto(`/payments/${payment!._id}`);
  await expect(page.getByText("บัญชีกลางเมื่อออกบิล", { exact: true })).toBeVisible();
  await expect(page.getByText("123-4-56789-0", { exact: true })).toBeVisible();

  // 3. Super Admin navigates to collection detail and triggers manual notice for unpaid members
  await loginAs(context, {
    email: adminEmail,
    name: "E2E Retro Admin",
    status: "active",
    isSuperAdmin: true,
    cohortCode,
    groupId,
  });

  await page.goto(`/admin/${cohortCode}/collections/${collection._id}`);
  const notifyBtn = page.getByRole("button", { name: /ส่งอีเมลเตือนผู้ค้างจ่าย \(1 คน\)/ });
  await expect(notifyBtn).toBeVisible();
  await notifyBtn.click();

  await expect(page.getByRole("heading", { name: "ส่งอีเมลเตือนผู้ค้างจ่าย" })).toBeVisible();
  await page.getByRole("button", { name: "ส่งอีเมลเตือน", exact: true }).click();
  await expect(page.getByText("เพิ่มอีเมลเข้าคิวแล้ว 1 คน").first()).toBeVisible();

  // Verify exactly 1 collection_notice job is now queued
  expect(
    await NotificationJobModel.countDocuments({
      groupId,
      collectionId: collection._id,
      paymentId: payment!._id,
      type: "collection_notice",
      status: "queued",
    }),
  ).toBe(1);
});
