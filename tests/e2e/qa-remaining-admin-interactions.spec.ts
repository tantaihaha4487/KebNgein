import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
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
  PaymentModel,
  SlipSubmissionModel,
  TreasuryEntryModel,
  UserModel,
} from "@/lib/db/models";
import { deleteReceiptFile, deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";

registerTestCohortReservationCleanup();

const SLIP_FIXTURE = path.resolve(__dirname, "../../public/icons/favicon-32.png");
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("QA: remaining cohort-admin interaction boundaries", () => {
  test("shows the active slip alongside its complete submission history", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const token = randomUUID();
    const adminEmail = `e2e-qa-admin-history-admin-${token}@ubu.ac.th`;
    const memberEmail = `e2e-qa-admin-history-member-${token}@ubu.ac.th`;
    const memberName = `สมาชิกประวัติสลิป ${token.slice(0, 8)}`;
    const studentId = randomTestStudentId(cohort.cohortCode);
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
    const slipFileIds: mongoose.Types.ObjectId[] = [];
    const slipIds: mongoose.Types.ObjectId[] = [];
    let collectionId: mongoose.Types.ObjectId | null = null;
    let paymentId: mongoose.Types.ObjectId | null = null;

    try {
      await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
      await connectE2eDb();
      const member = await UserModel.findOne({ email: memberEmail.toLowerCase() }).lean();
      if (!member) throw new Error("Slip history fixture member was not created");

      collectionId = new mongoose.Types.ObjectId();
      paymentId = new mongoose.Types.ObjectId();
      const oldSlipId = new mongoose.Types.ObjectId();
      const activeSlipId = new mongoose.Types.ObjectId();
      const slipBytes = await readFile(SLIP_FIXTURE);
      const oldSlipFileId = await uploadSlipFile(slipBytes, `qa-admin-history-old-${token}.png`, "image/png");
      const activeSlipFileId = await uploadSlipFile(slipBytes, `qa-admin-history-active-${token}.png`, "image/png");
      slipFileIds.push(oldSlipFileId, activeSlipFileId);
      slipIds.push(oldSlipId, activeSlipId);

      await CollectionModel.create({
        _id: collectionId,
        groupId,
        type: "urgent",
        title: `E2E ประวัติสลิป ${token}`,
        reason: "ทดสอบประวัติการส่งสลิปฝั่งแอดมิน",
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
      await PaymentModel.create({
        _id: paymentId,
        groupId,
        collectionId,
        userId: member._id,
        studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "pending_review",
        activeSlipSubmissionId: activeSlipId,
      });
      await SlipSubmissionModel.create([
        {
          _id: oldSlipId,
          groupId,
          paymentId,
          userId: member._id,
          gridfsFileId: oldSlipFileId,
          fileHash: `qa-admin-history-old-${token}`,
          mimeType: "image/png",
          fileSize: slipBytes.byteLength,
          submittedPaidAmountSatang: 9_000,
          createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
          supersededAt: new Date(Date.now() - 12 * 60 * 60 * 1000),
          supersededBy: activeSlipId,
        },
        {
          _id: activeSlipId,
          groupId,
          paymentId,
          userId: member._id,
          gridfsFileId: activeSlipFileId,
          fileHash: `qa-admin-history-active-${token}`,
          mimeType: "image/png",
          fileSize: slipBytes.byteLength,
          submittedPaidAmountSatang: 10_000,
          ocrExtractedAmountSatang: 10_000,
          memberNote: "สลิปฉบับล่าสุดสำหรับตรวจสอบ",
          createdAt: new Date(),
        },
      ]);

      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบประวัติสลิป",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/payments/${paymentId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: `E2E ประวัติสลิป ${token}`, level: 1 })).toBeVisible({ timeout: 20_000 });

      const activeFileLink = page.getByRole("link", { name: "เปิดไฟล์ขนาดเต็ม" });
      await expect(activeFileLink).toHaveAttribute("target", "_blank");
      await expect(activeFileLink).toHaveAttribute("href", `/api/slips/${activeSlipId}/file`);
      const activeSlipResponse = await context.request.get(`/api/slips/${activeSlipId}/file`);
      expect(activeSlipResponse.status()).toBe(200);
      expect(activeSlipResponse.headers()["content-type"]).toContain("image/png");

      const historyCard = page
        .getByRole("heading", { name: /^ประวัติการส่งสลิป \(\d+\)$/ })
        .locator("xpath=ancestor::section[1]");
      await expect(historyCard).toContainText("(2)");
      const historyLinks = historyCard.getByRole("link");
      await expect(historyLinks).toHaveCount(2);
      await expect(historyLinks.nth(0)).toHaveAttribute("href", `/api/slips/${activeSlipId}/file`);
      await expect(historyLinks.nth(1)).toHaveAttribute("href", `/api/slips/${oldSlipId}/file`);
      await expect(historyCard).toContainText("100.00");
      await expect(historyCard).toContainText("90.00");

      const oldSlipResponse = await context.request.get(`/api/slips/${oldSlipId}/file`);
      expect(oldSlipResponse.status()).toBe(200);
      expect(oldSlipResponse.headers()["content-type"]).toContain("image/png");
    } finally {
      await connectE2eDb();
      if (paymentId) await PaymentModel.deleteOne({ _id: paymentId, groupId });
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId, groupId });
      await SlipSubmissionModel.deleteMany({ _id: { $in: slipIds }, groupId });
      await AuditLogModel.deleteMany({ groupId });
      for (const fileId of slipFileIds) await deleteSlipFile(fileId).catch(() => undefined);
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(studentId);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });

  test("keeps a receipt retrievable after voiding an expense and removes the second-void action", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const token = randomUUID();
    const adminEmail = `e2e-qa-admin-receipt-void-admin-${token}@ubu.ac.th`;
    const title = `E2E ใบเสร็จหลังยกเลิก ${token}`;
    const voidReason = "ทดสอบยกเลิกรายการที่แนบใบเสร็จ";
    let receiptFileId: mongoose.Types.ObjectId | null = null;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบใบเสร็จและยกเลิก",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/balance`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.getByRole("button", { name: "เพิ่มรายจ่าย" }).click();
      const addDialog = page.getByRole("dialog");
      await addDialog.getByLabel("ชื่อรายการ").fill(title);
      await addDialog.getByLabel("จำนวนเงิน (฿)").fill("55.50");
      await addDialog.getByLabel("ใบเสร็จ (ถ้ามี)").setInputFiles({
        name: "voidable-receipt.png",
        mimeType: "image/png",
        buffer: PNG_BYTES,
      });
      await expect(addDialog.getByText("voidable-receipt.png", { exact: true })).toBeVisible();
      await addDialog.getByRole("button", { name: "เพิ่มรายจ่าย" }).click();
      await expect(addDialog).toBeHidden();

      const row = page.locator('[data-testid="treasury-entry"]:visible').filter({ hasText: title });
      await expect(row).toBeVisible();
      const receiptLink = row.getByRole("link", { name: "ดูใบเสร็จ" });
      await expect(receiptLink).toHaveAttribute("target", "_blank");
      const receiptUrl = await receiptLink.getAttribute("href");
      expect(receiptUrl).toMatch(/^\/api\/treasury\/entries\/.+\/receipt$/);
      const initialReceipt = await context.request.get(receiptUrl!);
      expect(initialReceipt.status()).toBe(200);
      expect(initialReceipt.headers()["content-type"]).toContain("image/png");

      await row.getByRole("button", { name: "ยกเลิก" }).click();
      const voidDialog = page.getByRole("alertdialog");
      await voidDialog.getByLabel("เหตุผลที่ยกเลิก").fill(voidReason);
      await voidDialog.getByRole("button", { name: "ยืนยันยกเลิก" }).click();

      const voidedRow = page.locator('[data-testid="treasury-entry"]:visible').filter({ hasText: title });
      await expect(voidedRow).toContainText("ยกเลิกแล้ว", { timeout: 20_000 });
      await expect(voidedRow).toContainText(`เหตุผล: ${voidReason}`);
      await expect(voidedRow.getByRole("button", { name: "ยกเลิก" })).toHaveCount(0);
      const retainedReceiptLink = voidedRow.getByRole("link", { name: "ดูใบเสร็จ" });
      await expect(retainedReceiptLink).toHaveAttribute("href", receiptUrl!);
      const retainedReceipt = await context.request.get(receiptUrl!);
      expect(retainedReceipt.status()).toBe(200);
      expect(retainedReceipt.headers()["content-type"]).toContain("image/png");

      await connectE2eDb();
      const entry = await TreasuryEntryModel.findOne({ groupId, title }).lean();
      expect(entry).toMatchObject({ status: "voided", voidReason });
      receiptFileId = entry?.receiptFileId ?? null;
    } finally {
      await connectE2eDb();
      const entry = await TreasuryEntryModel.findOne({ groupId, title }).lean();
      if (entry?.receiptFileId) await deleteReceiptFile(entry.receiptFileId).catch(() => undefined);
      if (receiptFileId && String(receiptFileId) !== String(entry?.receiptFileId ?? "")) {
        await deleteReceiptFile(receiptFileId).catch(() => undefined);
      }
      await TreasuryEntryModel.deleteMany({ groupId, title });
      await AuditLogModel.deleteMany({ groupId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });
});
