import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import mongoose from "mongoose";
import { loginAs } from "./helpers/login";
import { connectE2eDb } from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { deleteSlipFile } from "@/lib/storage/gridfs";

const SLIP_FIXTURE = path.join(__dirname, "..", "..", "public", "icons", "favicon-32.png");

function randomStudentId(): string {
  return Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("");
}

test.describe("payment workflow improvements", () => {
  test("admin can bulk approve an exact, non-duplicate slip", async ({ page, context }) => {
    const title = `E2E Bulk ${randomUUID()}`;
    const studentId = randomStudentId();
    const memberEmail = `e2e-bulk-member-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-bulk-admin-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Bulk Member" });
    await createActiveLinkedMember({ email: memberEmail, name: "E2E Bulk Member", studentRecordId });
    await connectE2eDb();
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    const collection = await CollectionModel.create({
      type: "urgent",
      title,
      amountPerMemberSatang: 10000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [
        {
          userId: member!._id,
          studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
          studentId,
          name: "E2E Bulk Member",
        },
      ],
    });
    const slip = await SlipSubmissionModel.create({
      paymentId: new mongoose.Types.ObjectId(),
      userId: member!._id,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: `bulk-${randomUUID()}`,
      mimeType: "image/png",
      fileSize: 10,
      submittedPaidAmountSatang: 10000,
    });
    const payment = await PaymentModel.create({
      collectionId: collection._id,
      userId: member!._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 10000,
      netAmountDueSatang: 10000,
      status: "pending_review",
      activeSlipSubmissionId: slip._id,
    });
    await SlipSubmissionModel.updateOne({ _id: slip._id }, { $set: { paymentId: payment._id } });

    try {
      await loginAs(context, { email: adminEmail, name: "E2E Bulk Admin", role: "admin", status: "active" });
      await page.goto(`/admin/payments?collectionId=${collection._id}`);
      const row = page.locator("tbody tr").filter({ hasText: title });
      await expect(row).toBeVisible();
      await row.getByRole("checkbox").check();
      await page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "อนุมัติที่เลือก" }).click();
      await expect(page.getByText("อนุมัติแล้ว 1 รายการ")).toBeVisible();
      await expect(row).toContainText("จ่ายแล้ว");

      const fresh = await PaymentModel.findById(payment._id).lean();
      expect(fresh?.status).toBe("paid");
    } finally {
      await PaymentModel.deleteOne({ _id: payment._id });
      await SlipSubmissionModel.deleteOne({ _id: slip._id });
      await CollectionModel.deleteOne({ _id: collection._id });
      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
    }
  });

  test("member can replace a pending slip and the previous submission is marked superseded", async ({
    context,
  }) => {
    const studentId = randomStudentId();
    const memberEmail = `e2e-replace-member-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Replace Member" });
    await createActiveLinkedMember({ email: memberEmail, name: "E2E Replace Member", studentRecordId });
    await connectE2eDb();
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    const collection = await CollectionModel.create({
      type: "urgent",
      title: `E2E Replace ${randomUUID()}`,
      amountPerMemberSatang: 10000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [
        {
          userId: member!._id,
          studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
          studentId,
          name: "E2E Replace Member",
        },
      ],
    });
    const payment = await PaymentModel.create({
      collectionId: collection._id,
      userId: member!._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 10000,
      netAmountDueSatang: 10000,
      status: "pending_review",
    });
    const previous = await SlipSubmissionModel.create({
      paymentId: payment._id,
      userId: member!._id,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: `previous-${randomUUID()}`,
      mimeType: "image/png",
      fileSize: 10,
      submittedPaidAmountSatang: 10000,
    });
    await PaymentModel.updateOne({ _id: payment._id }, { $set: { activeSlipSubmissionId: previous._id } });

    try {
      await loginAs(context, { email: memberEmail, name: "E2E Replace Member", status: "active" });
      const buffer = fs.readFileSync(SLIP_FIXTURE);
      const postReplacement = () =>
        context.request.post(`/api/member/payments/${payment._id}/slip`, {
          multipart: {
            file: { name: "replacement.png", mimeType: "image/png", buffer },
            paidAmountBaht: "100",
          },
        });

      const response = await postReplacement();
      expect(response.status()).toBe(200);
      const freshPayment = await PaymentModel.findById(payment._id).lean();
      expect(freshPayment?.status).toBe("pending_review");
      expect(String(freshPayment?.activeSlipSubmissionId)).not.toBe(String(previous._id));

      const history = await SlipSubmissionModel.find({ paymentId: payment._id }).sort({ createdAt: 1 }).lean();
      expect(history).toHaveLength(2);
      expect(history[0].supersededAt).toBeTruthy();

      const secondResponse = await postReplacement();
      expect(secondResponse.status()).toBe(200);
      expect(await SlipSubmissionModel.countDocuments({ paymentId: payment._id })).toBe(3);
    } finally {
      const submissions = await SlipSubmissionModel.find({ paymentId: payment._id }).lean();
      for (const submission of submissions) {
        try {
          await deleteSlipFile(submission.gridfsFileId);
        } catch {
          // The fixture's previous fake GridFS id intentionally has no file to delete.
        }
      }
      await SlipSubmissionModel.deleteMany({ paymentId: payment._id });
      await PaymentModel.deleteOne({ _id: payment._id });
      await CollectionModel.deleteOne({ _id: collection._id });
      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
    }
  });
});
