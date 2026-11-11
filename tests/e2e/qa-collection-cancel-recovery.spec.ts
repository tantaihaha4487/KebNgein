import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { loginAs } from "./helpers/login";
import {
  connectE2eDb,
  createRandomTestCohort,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import {
  AuditLogModel,
  CohortGroupModel,
  CollectionModel,
  MemberBalanceLedgerModel,
  PaymentModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";

registerTestCohortReservationCleanup();

test.describe("collection cancellation recovery", () => {
  test("refreshes a stale cancellation preview before allowing cancellation", async ({ page, context }) => {
    test.setTimeout(120_000);
    const { cohortCode, groupId } = await createRandomTestCohort();
    const groupObjectId = new mongoose.Types.ObjectId(groupId);
    const adminEmail = `e2e-qa-cancel-recovery-admin-${randomUUID()}@ubu.ac.th`;
    const title = `E2E QA ยกเลิกตัวอย่างค้าง ${randomUUID()}`;
    const collectionId = new mongoose.Types.ObjectId();
    const paymentId = new mongoose.Types.ObjectId();

    try {
      const adminUserId = await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบตัวอย่างค้าง",
        isGroupAdmin: true,
        cohortCode,
        groupId,
        status: "active",
      });

      await connectE2eDb();
      const admin = await UserModel.findById(adminUserId).lean();
      if (!admin?.studentRecordId) throw new Error("Group-admin fixture has no linked student record");
      const studentRecord = await StudentRecordModel.findById(admin.studentRecordId).lean();
      if (!studentRecord) throw new Error("Group-admin fixture student record was not found");

      await CollectionModel.create({
        _id: collectionId,
        groupId: groupObjectId,
        type: "urgent",
        title,
        reason: "ทดสอบการโหลดตัวอย่างยกเลิกใหม่",
        amountPerMemberSatang: 10_000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        createdBy: admin._id,
        memberSnapshot: [{
          userId: admin._id,
          studentRecordId: studentRecord._id,
          studentId: studentRecord.studentId,
          name: studentRecord.fullName,
        }],
      });
      await PaymentModel.create({
        _id: paymentId,
        groupId: groupObjectId,
        collectionId,
        userId: admin._id,
        studentRecordId: studentRecord._id,
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "unpaid",
      });

      await page.goto(`/admin/${cohortCode}/collections/${collectionId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.getByRole("button", { name: "ยกเลิกรายการ" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toContainText("สมาชิกที่จ่ายเงินสดแล้ว 0 คน");
      await expect(dialog.getByRole("button", { name: "ยืนยันยกเลิกรายการ" })).toBeDisabled();

      // A payment revision after the preview makes the first confirmation stale. The UI
      // should reload the preview, retain the reason, and allow the same cancellation safely.
      await PaymentModel.updateOne({ _id: paymentId, groupId: groupObjectId }, { $inc: { mutationRevision: 1 } });
      await dialog.getByLabel("เหตุผลการยกเลิก (จำเป็น)").fill("ยกเลิกหลังตรวจสอบข้อมูลล่าสุด");

      const staleResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohortCode}/collections/${collectionId}/cancel`),
      );
      await dialog.getByRole("button", { name: "ยืนยันยกเลิกรายการ" }).click();
      const staleResponse = await staleResponsePromise;
      expect(staleResponse.status()).toBe(409);
      await expect(page.getByText("มีสมาชิกหรือยอดชำระเปลี่ยนหลังจากดูตัวอย่าง กรุณาโหลดตัวอย่างใหม่", { exact: true })).toBeVisible();
      await expect(dialog.getByLabel("เหตุผลการยกเลิก (จำเป็น)")).toHaveValue("ยกเลิกหลังตรวจสอบข้อมูลล่าสุด");
      await expect(dialog.getByRole("button", { name: "ยืนยันยกเลิกรายการ" })).toBeEnabled();

      const cancelResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohortCode}/collections/${collectionId}/cancel`),
      );
      await dialog.getByRole("button", { name: "ยืนยันยกเลิกรายการ" }).click();
      const cancelResponse = await cancelResponsePromise;
      expect(cancelResponse.status()).toBe(200);
      await expect(page.getByText("ยกเลิกแล้วและล็อกการแก้ไข ประวัติการชำระเงินยังอยู่", { exact: true })).toBeVisible();

      await expect.poll(async () => {
        const collection = await CollectionModel.findById(collectionId).lean();
        return { status: collection?.status, pendingCancellation: collection?.pendingCancellation };
      }).toEqual({ status: "cancelled", pendingCancellation: null });
      await expect.poll(async () => (await PaymentModel.findById(paymentId).lean())?.cancellationReversedAt).not.toBeNull();
    } finally {
      await connectE2eDb();
      await AuditLogModel.deleteMany({ groupId: groupObjectId });
      await PaymentModel.deleteMany({ _id: paymentId, groupId: groupObjectId });
      await CollectionModel.deleteOne({ _id: collectionId, groupId: groupObjectId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: groupObjectId });
    }
  });

  test("resumes an interrupted cancellation from the rendered recovery control", async ({ page, context }) => {
    test.setTimeout(120_000);
    const { cohortCode, groupId } = await createRandomTestCohort();
    const groupObjectId = new mongoose.Types.ObjectId(groupId);
    const adminEmail = `e2e-qa-cancel-resume-admin-${randomUUID()}@ubu.ac.th`;
    const title = `E2E QA กู้คืนการยกเลิก ${randomUUID()}`;
    const collectionId = new mongoose.Types.ObjectId();
    const paymentId = new mongoose.Types.ObjectId();
    const operationId = new mongoose.Types.ObjectId();
    const previewHash = "b".repeat(64);
    const reason = "กู้คืนการยกเลิกที่หยุดค้าง";
    const creditToReturnSatang = 4_000;

    try {
      const adminUserId = await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบกู้คืนการยกเลิก",
        isGroupAdmin: true,
        cohortCode,
        groupId,
        status: "active",
      });

      await connectE2eDb();
      const admin = await UserModel.findById(adminUserId).lean();
      if (!admin?.studentRecordId) throw new Error("Group-admin fixture has no linked student record");
      const studentRecord = await StudentRecordModel.findById(admin.studentRecordId).lean();
      if (!studentRecord) throw new Error("Group-admin fixture student record was not found");

      await CollectionModel.create({
        _id: collectionId,
        groupId: groupObjectId,
        type: "urgent",
        title,
        reason: "ทดสอบการกู้คืนการยกเลิกที่หยุดค้าง",
        amountPerMemberSatang: creditToReturnSatang,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "cancelled",
        createdBy: admin._id,
        memberSnapshot: [{
          userId: admin._id,
          studentRecordId: studentRecord._id,
          studentId: studentRecord.studentId,
          name: studentRecord.fullName,
        }],
        pendingCancellation: {
          operationId,
          actorUserId: admin._id,
          actorEmail: admin.email,
          reason,
          previewHash,
          statusCounts: { unpaid: 0, rejected: 0, pending_review: 0, paid_by_credit: 1, paid: 0 },
          reversalEligiblePaymentCount: 1,
          cashPaidPaymentCount: 0,
          creditReturnedSatang: creditToReturnSatang,
          debtRestoredSatang: 0,
        },
      });
      await PaymentModel.create({
        _id: paymentId,
        groupId: groupObjectId,
        collectionId,
        userId: admin._id,
        studentRecordId: studentRecord._id,
        originalAmountSatang: creditToReturnSatang,
        balanceAppliedSatang: creditToReturnSatang,
        netAmountDueSatang: 0,
        paidAmountSatang: 0,
        status: "paid_by_credit",
      });

      await page.goto(`/admin/${cohortCode}/collections/${collectionId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("คืนเครดิตและยอดค้างยังไม่ครบ กด “คืนยอดต่อ”", { exact: true })).toBeVisible();

      const resumeResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohortCode}/collections/${collectionId}/cancel`),
      );
      await page.getByRole("button", { name: "คืนยอดต่อ", exact: true }).click();
      const resumeResponse = await resumeResponsePromise;
      expect(resumeResponse.status()).toBe(200);
      await expect(page.getByText("คืนเครดิตและยอดค้างครบแล้ว", { exact: true })).toBeVisible();

      await expect.poll(async () => {
        const collection = await CollectionModel.findById(collectionId).lean();
        return {
          status: collection?.status,
          pendingCancellation: collection?.pendingCancellation,
          cancellationOperationId: collection?.cancellation?.operationId
            ? String(collection.cancellation.operationId)
            : null,
        };
      }).toEqual({
        status: "cancelled",
        pendingCancellation: null,
        cancellationOperationId: String(operationId),
      });
      await expect.poll(async () => {
        const payment = await PaymentModel.findById(paymentId).lean();
        return {
          status: payment?.status,
          balanceAppliedSatang: payment?.balanceAppliedSatang,
          cancellationReversalPending: payment?.cancellationReversalPending,
          cancellationReversed: Boolean(payment?.cancellationReversedAt),
        };
      }).toEqual({
        status: "paid_by_credit",
        balanceAppliedSatang: creditToReturnSatang,
        cancellationReversalPending: false,
        cancellationReversed: true,
      });

      const restoredAdmin = await UserModel.findById(admin._id).lean();
      expect(restoredAdmin?.balanceSatang).toBe(creditToReturnSatang);
      expect(restoredAdmin?.pendingBalanceEntry).toBeNull();
      const reversalLedger = await MemberBalanceLedgerModel.find({
        groupId: groupObjectId,
        userId: admin._id,
        collectionId,
        paymentId,
        sourceType: "collection_cancelled",
      }).lean();
      expect(reversalLedger).toHaveLength(1);
      expect(reversalLedger[0]).toMatchObject({ amountDeltaSatang: creditToReturnSatang, balanceAfterSatang: creditToReturnSatang });
    } finally {
      await connectE2eDb();
      await AuditLogModel.deleteMany({ groupId: groupObjectId });
      await MemberBalanceLedgerModel.deleteMany({ groupId: groupObjectId });
      await PaymentModel.deleteMany({ _id: paymentId, groupId: groupObjectId });
      await CollectionModel.deleteOne({ _id: collectionId, groupId: groupObjectId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: groupObjectId });
    }
  });
});
