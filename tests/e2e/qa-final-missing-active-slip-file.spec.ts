import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { CohortGroupModel, CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test("returns a safe 404 when an active payment slip points to a missing GridFS file", async ({ page, context }) => {
  test.setTimeout(120_000);

  const token = randomUUID();
  const cohort = await createRandomTestCohort();
  const groupId = new mongoose.Types.ObjectId(cohort.groupId);
  const adminEmail = `e2e-missing-active-slip-admin-${token}@ubu.ac.th`;
  const memberEmail = `e2e-missing-active-slip-member-${token}@ubu.ac.th`;
  const studentId = randomTestStudentId(cohort.cohortCode);
  const memberName = `สมาชิกสลิปไฟล์หาย ${token.slice(0, 8)}`;
  let studentRecordId: string | null = null;
  let collectionId: mongoose.Types.ObjectId | null = null;
  let paymentId: mongoose.Types.ObjectId | null = null;
  let slipId: mongoose.Types.ObjectId | null = null;

  try {
    studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
    await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });

    const member = await UserModel.findOne({ email: memberEmail }).lean();
    if (!member) throw new Error("Could not create missing active-slip member");

    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E active slip file missing ${token}`,
      reason: "ทดสอบไฟล์สลิปล่าสุดที่หายจากพื้นที่จัดเก็บ",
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
    collectionId = collection._id;
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: member._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 10_000,
      netAmountDueSatang: 10_000,
      status: "pending_review",
    });
    paymentId = payment._id;
    const slip = await SlipSubmissionModel.create({
      groupId,
      paymentId: payment._id,
      userId: member._id,
      // The submission exists, but this ObjectId is deliberately absent from the slips GridFS bucket.
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: `e2e-missing-active-slip-${token}`,
      mimeType: "image/png",
      fileSize: PNG_SIGNATURE.length,
      submittedPaidAmountSatang: 10_000,
      memberNote: "สลิปทดสอบที่ไฟล์ต้นฉบับหายไป",
    });
    slipId = slip._id;
    await PaymentModel.updateOne({ _id: payment._id, groupId }, { $set: { activeSlipSubmissionId: slip._id } });

    await loginAs(context, {
      email: adminEmail,
      name: "ผู้ดูแลทดสอบสลิปไฟล์หาย",
      isGroupAdmin: true,
      cohortCode: cohort.cohortCode,
      status: "active",
    });

    await page.goto(`/admin/${cohort.cohortCode}/payments/${payment._id}`, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: collection.title, level: 1 })).toBeVisible();

    const slipUrl = `/api/slips/${slip._id}/file`;
    const fullSizeLink = page.getByRole("link", { name: "เปิดไฟล์ขนาดเต็ม", exact: true });
    await expect(fullSizeLink).toHaveCount(1);
    await expect(fullSizeLink).toHaveAttribute("href", slipUrl);
    await expect(page.getByRole("img", { name: "สลิปโอนเงิน" })).toHaveAttribute("src", slipUrl);

    const response = await context.request.get(slipUrl);
    expect(response.status()).toBe(404);
    expect(response.headers()["content-type"] ?? "").toContain("application/json");
    const body = await response.body();
    expect(body.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)).toBe(false);
    expect(JSON.parse(body.toString("utf8"))).toEqual({ error: "ไม่พบไฟล์สลิป" });
  } finally {
    await connectE2eDb();
    if (slipId) await SlipSubmissionModel.deleteOne({ _id: slipId, groupId });
    if (paymentId) await PaymentModel.deleteOne({ _id: paymentId, groupId });
    if (collectionId) await CollectionModel.deleteOne({ _id: collectionId, groupId });
    await deleteMockUser(memberEmail);
    await deleteMockUser(adminEmail);
    if (studentRecordId) await deleteStudentRecord(studentId);
    await CohortGroupModel.deleteOne({ _id: groupId });
  }
});
