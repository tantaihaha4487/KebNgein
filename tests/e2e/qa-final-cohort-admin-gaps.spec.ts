import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import {
  CohortGroupModel,
  CollectionModel,
  PaymentModel,
  SlipSubmissionModel,
  TreasuryEntryModel,
  UserModel,
} from "@/lib/db/models";
import { deleteReceiptFile, uploadReceiptFile } from "@/lib/storage/gridfs";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("QA: final cohort-admin coverage gaps", () => {
  test("shows non-zero pending work in the cohort dashboard queue", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const token = randomUUID();
    const adminEmail = `e2e-final-dashboard-admin-${token}@ubu.ac.th`;
    const memberEmail = `e2e-final-dashboard-member-${token}@ubu.ac.th`;
    const studentId = randomTestStudentId(cohort.cohortCode);
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: `สมาชิกคิวงาน ${token.slice(0, 8)}`,
    });
    await createActiveLinkedMember({
      email: memberEmail,
      name: `สมาชิกคิวงาน ${token.slice(0, 8)}`,
      studentRecordId,
    });
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    if (!member) throw new Error("Could not create dashboard queue member");

    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E dashboard queue ${token}`,
      reason: "ทดสอบรายการที่รอตรวจสอบบนแดชบอร์ด",
      amountPerMemberSatang: 10_000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [{
        userId: member._id,
        studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
        studentId,
        name: `สมาชิกคิวงาน ${token.slice(0, 8)}`,
      }],
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: member._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 10_000,
      netAmountDueSatang: 10_000,
      status: "pending_review",
    });

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลคิวงานแดชบอร์ด",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}`, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible();

      const reviewLink = page.locator(
        `main a[href="/admin/${cohort.cohortCode}/payments?status=pending_review"]`,
      );
      await expect(reviewLink).toHaveCount(1);
      await expect(reviewLink).toContainText("สลิปรอตรวจสอบ");
      await expect(reviewLink.getByText("1", { exact: true })).toBeVisible();

      const failedLink = page.locator(
        `main a[href="/admin/${cohort.cohortCode}/notifications?status=failed"]`,
      );
      await expect(failedLink.getByText("0", { exact: true })).toBeVisible();

      const driftLink = page.locator(`main a[href="/admin/${cohort.cohortCode}/members"]`).filter({
        hasText: "ยอดคงเหลือไม่ตรงกับประวัติ",
      });
      await expect(driftLink.getByText("0", { exact: true })).toBeVisible();
      await expect(page.getByText("ไม่มีงานค้าง", { exact: true })).toHaveCount(0);
    } finally {
      await connectE2eDb();
      await PaymentModel.deleteOne({ _id: payment._id, groupId });
      await CollectionModel.deleteOne({ _id: collection._id, groupId });
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(studentId);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });

  test("keeps collection edit and cancel dialogs usable after server errors", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const token = randomUUID();
    const adminEmail = `e2e-final-collection-errors-${token}@ubu.ac.th`;
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E collection errors ${token}`,
      reason: "ทดสอบการกู้คืนจากข้อผิดพลาดของตัวอย่างรายการ",
      amountPerMemberSatang: 10_000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [],
    });
    const editPreviewUrl = `**/api/admin/${cohort.cohortCode}/collections/${collection._id}/edit/preview`;
    const cancelPreviewUrl = `**/api/admin/${cohort.cohortCode}/collections/${collection._id}/cancel/preview`;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบข้อผิดพลาดรายการ",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/collections/${collection._id}`, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { name: collection.title, level: 1 })).toBeVisible();

      await page.route(editPreviewUrl, async (route) => {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "ระบบทดสอบตรวจผลกระทบล้มเหลว" }),
        });
      });
      await page.getByRole("button", { name: "แก้ไขรายการ" }).click();
      const editDialog = page.getByRole("alertdialog");
      await editDialog.getByRole("button", { name: "ตรวจผลกระทบก่อนบันทึก" }).click();
      await expect(page.getByText("ระบบทดสอบตรวจผลกระทบล้มเหลว", { exact: true })).toBeVisible();
      await expect(editDialog.getByRole("heading", { name: "แก้ไขรายการเก็บเงิน" })).toBeVisible();
      await page.unroute(editPreviewUrl);
      await editDialog.getByRole("button", { name: "ปิด" }).click();

      await page.route(cancelPreviewUrl, async (route) => {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "ระบบทดสอบโหลดตัวอย่างล้มเหลว" }),
        });
      });
      await page.getByRole("button", { name: "ยกเลิกรายการ" }).click();
      const cancelDialog = page.getByRole("alertdialog");
      await expect(page.getByText("ระบบทดสอบโหลดตัวอย่างล้มเหลว", { exact: true })).toBeVisible();
      await expect(cancelDialog).toBeVisible();
      await expect(cancelDialog.getByRole("button", { name: "ยืนยันยกเลิกรายการ" })).toBeDisabled();
      await page.unroute(cancelPreviewUrl);

      const unchanged = await CollectionModel.findById(collection._id).lean();
      expect(unchanged).toMatchObject({ status: "active", amountPerMemberSatang: 10_000 });
    } finally {
      await connectE2eDb();
      await CollectionModel.deleteOne({ _id: collection._id, groupId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });

  test("renders the no-active-slip state and reports a missing history file safely", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const token = randomUUID();
    const adminEmail = `e2e-final-slip-missing-admin-${token}@ubu.ac.th`;
    const memberEmail = `e2e-final-slip-missing-member-${token}@ubu.ac.th`;
    const studentId = randomTestStudentId(cohort.cohortCode);
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: `สมาชิกไฟล์หาย ${token.slice(0, 8)}`,
    });
    await createActiveLinkedMember({
      email: memberEmail,
      name: `สมาชิกไฟล์หาย ${token.slice(0, 8)}`,
      studentRecordId,
    });
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    if (!member) throw new Error("Could not create missing-slip member");

    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E missing slip ${token}`,
      reason: "ทดสอบสถานะไม่มีสลิปล่าสุด",
      amountPerMemberSatang: 10_000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [{
        userId: member._id,
        studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
        studentId,
        name: `สมาชิกไฟล์หาย ${token.slice(0, 8)}`,
      }],
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: member._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 10_000,
      netAmountDueSatang: 10_000,
      status: "unpaid",
      activeSlipSubmissionId: null,
    });
    const slip = await SlipSubmissionModel.create({
      groupId,
      paymentId: payment._id,
      userId: member._id,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: `e2e-missing-slip-${token}`,
      mimeType: "image/png",
      fileSize: PNG_BYTES.byteLength,
      submittedPaidAmountSatang: 10_000,
      memberNote: "สลิปเก่าที่ไฟล์ถูกลบจากพื้นที่จัดเก็บ",
    });

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบไฟล์สลิปหาย",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/payments/${payment._id}`, { waitUntil: "networkidle" });
      await expect(page.getByRole("heading", { name: collection.title, level: 1 })).toBeVisible();
      await expect(page.getByText("ยังไม่มีสลิป", { exact: true })).toBeVisible();
      await expect(page.getByText("ไม่มีข้อมูลให้ตรวจ", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "อนุมัติ", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "ปฏิเสธ", exact: true })).toHaveCount(0);

      const historyCard = page
        .getByRole("heading", { name: /^ประวัติการส่งสลิป \(\d+\)$/ })
        .locator("xpath=ancestor::section[1]");
      const historyLink = historyCard.getByRole("link");
      await expect(historyLink).toHaveCount(1);
      await expect(historyLink).toHaveAttribute("href", `/api/slips/${slip._id}/file`);
      const response = await context.request.get(`/api/slips/${slip._id}/file`);
      expect(response.status()).toBe(404);
      expect((await response.json()).error).toBe("ไม่พบไฟล์สลิป");
    } finally {
      await connectE2eDb();
      await SlipSubmissionModel.deleteOne({ _id: slip._id, groupId });
      await PaymentModel.deleteOne({ _id: payment._id, groupId });
      await CollectionModel.deleteOne({ _id: collection._id, groupId });
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(studentId);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });

  test("hides a treasury receipt from an active member of another cohort", async ({ context }) => {
    test.setTimeout(120_000);
    const ownerCohort = await createRandomTestCohort();
    const otherCohort = await createRandomTestCohort();
    const ownerEmail = `e2e-final-receipt-owner-${randomUUID()}@ubu.ac.th`;
    const otherEmail = `e2e-final-receipt-other-${randomUUID()}@ubu.ac.th`;
    const title = `E2E cross cohort receipt ${randomUUID()}`;
    const receiptFileId = await uploadReceiptFile(PNG_BYTES, "cross-cohort-receipt.png", "image/png");
    let entryId: mongoose.Types.ObjectId | null = null;

    try {
      const ownerId = await loginAs(context, {
        email: ownerEmail,
        name: "ผู้ดูแลเจ้าของใบเสร็จ",
        isGroupAdmin: true,
        cohortCode: ownerCohort.cohortCode,
        status: "active",
      });
      const entry = await TreasuryEntryModel.create({
        groupId: new mongoose.Types.ObjectId(ownerCohort.groupId),
        entryType: "income",
        title,
        amountSatang: 1_000,
        occurredOn: new Date(),
        receiptFileId,
        receiptMimeType: "image/png",
        receiptFileSize: PNG_BYTES.byteLength,
        status: "active",
        createdBy: new mongoose.Types.ObjectId(ownerId),
      });
      entryId = entry._id;

      await loginAs(context, {
        email: otherEmail,
        name: "สมาชิกต่างรุ่น",
        cohortCode: otherCohort.cohortCode,
        status: "active",
      });
      const blocked = await context.request.get(`/api/treasury/entries/${entry._id}/receipt`);
      expect(blocked.status()).toBe(404);
      expect((await blocked.json()).error).toBe("ไม่พบไฟล์ใบเสร็จ");
      expect(blocked.headers()["content-type"] ?? "").not.toContain("image/");

      await loginAs(context, {
        email: ownerEmail,
        name: "ผู้ดูแลเจ้าของใบเสร็จ",
        isGroupAdmin: true,
        cohortCode: ownerCohort.cohortCode,
        status: "active",
      });
      const allowed = await context.request.get(`/api/treasury/entries/${entry._id}/receipt`);
      expect(allowed.status()).toBe(200);
      expect(allowed.headers()["content-type"]).toContain("image/png");
    } finally {
      await connectE2eDb();
      if (entryId) await TreasuryEntryModel.deleteOne({ _id: entryId });
      await deleteReceiptFile(receiptFileId).catch(() => undefined);
      await deleteMockUser(ownerEmail);
      await deleteMockUser(otherEmail);
      await CohortGroupModel.deleteOne({ _id: ownerCohort.groupId });
      await CohortGroupModel.deleteOne({ _id: otherCohort.groupId });
    }
  });
});
