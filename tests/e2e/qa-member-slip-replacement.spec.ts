import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import mongoose from "mongoose";
import { loginAs } from "./helpers/login";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import {
  AuditLogModel,
  CollectionModel,
  NotificationJobModel,
  NotificationLogModel,
  PaymentModel,
  SlipSubmissionModel,
  UserModel,
} from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";
import { memberSlipUploadFormMessages } from "@/i18n/messages/th/payments/member";

registerTestCohortReservationCleanup();

const SLIP_FIXTURE = path.join(__dirname, "..", "..", "src", "app", "icon.png");

test.describe("QA: member pending slip replacement", () => {
  test("member replaces a pending slip through the payment page and sees refreshed history", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);

    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const memberEmail = `e2e-qa-member-slip-replacement-${randomUUID()}@ubu.ac.th`;
    const memberName = "สมาชิกทดสอบแทนที่สลิป";
    const collectionTitle = `E2E QA แทนที่สลิป ${randomUUID()}`;

    let collectionId: mongoose.Types.ObjectId | null = null;
    let paymentId: mongoose.Types.ObjectId | null = null;
    let previousSlipId: mongoose.Types.ObjectId | null = null;
    let previousSlipFileId: string | null = null;

    try {
      const studentRecordId = await createAvailableStudentRecord({
        studentId,
        fullName: memberName,
      });
      await createActiveLinkedMember({
        email: memberEmail,
        name: memberName,
        studentRecordId,
      });

      await connectE2eDb();
      const member = await UserModel.findOne({ email: memberEmail.toLowerCase() }).lean();
      if (!member?.groupId || !member.studentRecordId) {
        throw new Error("Replacement fixture member was not linked");
      }

      const groupId = new mongoose.Types.ObjectId(String(member.groupId));
      const recordId = new mongoose.Types.ObjectId(String(member.studentRecordId));
      collectionId = new mongoose.Types.ObjectId();
      paymentId = new mongoose.Types.ObjectId();
      previousSlipId = new mongoose.Types.ObjectId();

      const slipBytes = fs.readFileSync(SLIP_FIXTURE);
      previousSlipFileId = String(await uploadSlipFile(
        slipBytes,
        "qa-member-slip-replacement-previous.png",
        "image/png",
      ));

      await CollectionModel.create({
        _id: collectionId,
        groupId,
        type: "urgent",
        title: collectionTitle,
        amountPerMemberSatang: 10_000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{
          userId: member._id,
          studentRecordId: recordId,
          studentId,
          name: memberName,
        }],
      });
      await PaymentModel.create({
        _id: paymentId,
        groupId,
        collectionId,
        userId: member._id,
        studentRecordId: recordId,
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "pending_review",
        activeSlipSubmissionId: previousSlipId,
      });
      await SlipSubmissionModel.create({
        _id: previousSlipId,
        groupId,
        paymentId,
        userId: member._id,
        gridfsFileId: previousSlipFileId,
        fileHash: `previous-${randomUUID()}`,
        mimeType: "image/png",
        fileSize: slipBytes.byteLength,
        submittedPaidAmountSatang: 9_000,
        memberNote: "สลิปเดิม",
      });

      await loginAs(context, {
        email: memberEmail,
        name: memberName,
        status: "active",
        studentRecordId,
        cohortCode: cohort.cohortCode,
      });
      await page.goto(`/payments/${paymentId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: collectionTitle })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("แอดมินกำลังตรวจสลิป ไม่ต้องโอนซ้ำ", { exact: true })).toBeVisible();
      const latestCard = page.getByRole("heading", { name: "สลิปที่ส่งล่าสุด", exact: true }).locator("xpath=../..");
      await expect(latestCard).toBeVisible();
      await expect(latestCard).toContainText("฿90.00");

      const replacementDetails = page.locator("details").filter({ hasText: "สลิปใหม่จะแทนที่สลิปเดิม" });
      await expect(replacementDetails).toBeVisible();
      await replacementDetails.locator("summary").first().click();
      await expect(replacementDetails.getByText("สลิปใหม่จะแทนที่สลิปเดิม", { exact: true })).toBeVisible();

      const fileInput = replacementDetails.locator("input[type='file']");
      await expect(fileInput).toHaveCount(1);
      await fileInput.setInputFiles(SLIP_FIXTURE);
      await expect(replacementDetails.getByRole("img", { name: "ตัวอย่างสลิป" })).toBeVisible({ timeout: 20_000 });

      const amountInput = replacementDetails.getByLabel("ยอดที่จ่ายจริง (฿)");
      await replacementDetails.getByRole("button", { name: /ใช้ยอดค้าง/ }).click();
      await expect(amountInput).toHaveValue("100");
      await replacementDetails.getByText("เพิ่มหมายเหตุถึงแอดมิน (ถ้ามี)", { exact: true }).click();
      await replacementDetails.getByLabel("หมายเหตุ (ถ้ามี)").fill("สลิปใหม่");

      const submitButton = replacementDetails.getByRole("button", { name: "ส่งสลิปใหม่" });
      await expect(submitButton).toBeEnabled({ timeout: 30_000 });
      const responsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/member/payments/${paymentId}/slip`)
      );
      await submitButton.click();
      const response = await responsePromise;
      expect(response.status()).toBe(200);
      expect(await response.json()).toEqual({ ok: true, slipSubmissionId: expect.stringMatching(/^[a-f0-9]{24}$/) });
      await expect(page.getByRole("button", { name: memberSlipUploadFormMessages.submit3 })).toBeVisible({ timeout: 10_000 });

      // A full reload proves the replacement was persisted and rendered by the server page.
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: collectionTitle })).toBeVisible({ timeout: 30_000 });

      await expect(latestCard).toContainText("฿100.00");
      await expect(latestCard).toContainText("สลิปใหม่");
      await expect(latestCard).not.toContainText("฿90.00");

      const historyCard = page.getByRole("heading", { name: "ประวัติการส่งสลิป", exact: true }).locator("xpath=../..");
      await expect(historyCard.getByText("ถูกแทนที่", { exact: true })).toHaveCount(1);
      await expect(historyCard).toContainText("สลิปเดิม");
      await expect(historyCard.getByRole("link", { name: /฿\s*90\.00/ })).toBeVisible();
      await expect(historyCard.getByRole("link", { name: /฿\s*100\.00/ })).toBeVisible();

      await connectE2eDb();
      const freshPayment = await PaymentModel.findById(paymentId).lean();
      const previousSlip = await SlipSubmissionModel.findById(previousSlipId).lean();
      const replacementSlip = freshPayment?.activeSlipSubmissionId
        ? await SlipSubmissionModel.findById(freshPayment.activeSlipSubmissionId).lean()
        : null;

      expect(freshPayment?.status).toBe("pending_review");
      expect(String(freshPayment?.activeSlipSubmissionId)).not.toBe(String(previousSlipId));
      expect(previousSlip?.supersededAt).toBeTruthy();
      expect(String(previousSlip?.supersededBy)).toBe(String(freshPayment?.activeSlipSubmissionId));
      expect(replacementSlip).toMatchObject({
        paymentId,
        submittedPaidAmountSatang: 10_000,
        memberNote: "สลิปใหม่",
        supersededAt: null,
      });
      expect(await SlipSubmissionModel.countDocuments({ paymentId })).toBe(2);
    } finally {
      await connectE2eDb();

      const submissionRows = paymentId
        ? await SlipSubmissionModel.find({ paymentId }, { gridfsFileId: 1 }).lean()
        : [];
      const fileIds = new Set<string>([
        ...(previousSlipFileId ? [previousSlipFileId] : []),
        ...submissionRows.map((submission) => String(submission.gridfsFileId)),
      ]);
      for (const fileId of fileIds) {
        try {
          await deleteSlipFile(fileId);
        } catch {
          // The route removes its file when a concurrent update loses the CAS.
        }
      }

      if (paymentId) {
        const jobs = await NotificationJobModel.find({ paymentId }, { _id: 1 }).lean();
        await NotificationLogModel.deleteMany({ notificationJobId: { $in: jobs.map((job) => job._id) } });
        await NotificationJobModel.deleteMany({ paymentId });
        await AuditLogModel.deleteMany({ entityId: paymentId });
        await SlipSubmissionModel.deleteMany({ paymentId });
        await PaymentModel.deleteOne({ _id: paymentId });
      }
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId });

      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
    }
  });
});
