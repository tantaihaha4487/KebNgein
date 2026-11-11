import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { CohortGroupModel, CollectionModel, PaymentModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("QA: collection edit conflict recovery", () => {
  test("keeps the edit draft retryable after a 409 commit conflict", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const token = randomUUID();
    const adminEmail = `e2e-final-edit-conflict-admin-${token}@ubu.ac.th`;
    const title = `E2E edit conflict ${token}`;
    const reason = "ทดสอบการแก้ไขรายการเมื่อข้อมูลชนกัน";
    const draftTitle = `E2E draft after conflict ${token}`;
    const draftReason = "ร่างข้อมูลต้องยังอยู่หลังบันทึกไม่สำเร็จ";
    const collectionId = new mongoose.Types.ObjectId();

    try {
      const adminUserId = await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบกู้คืนการแก้ไข",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const admin = await UserModel.findById(adminUserId).lean();
      if (!admin?.studentRecordId) throw new Error("Group-admin fixture has no linked student record");
      const studentRecord = await StudentRecordModel.findById(admin.studentRecordId).lean();
      if (!studentRecord) throw new Error("Group-admin fixture student record was not found");

      await CollectionModel.create({
        _id: collectionId,
        groupId,
        type: "urgent",
        title,
        reason,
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
        groupId,
        collectionId,
        userId: admin._id,
        studentRecordId: studentRecord._id,
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "unpaid",
      });

      const beforeCollection = await CollectionModel.findById(collectionId).lean();
      const beforePayment = await PaymentModel.findOne({ collectionId, groupId }).lean();
      if (!beforeCollection || !beforePayment) throw new Error("Edit conflict fixture was not created");

      const editPath = `/api/admin/${cohort.cohortCode}/collections/${collectionId}`;
      const conflictMessage = "รายการนี้เปลี่ยนแปลงแล้ว กรุณาตรวจสอบตัวอย่างใหม่";
      let commitRequests = 0;
      await page.route(`**${editPath}`, async (route) => {
        if (route.request().method() !== "PUT") {
          await route.continue();
          return;
        }
        commitRequests += 1;
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({ error: conflictMessage }),
        });
      });

      await page.goto(`/admin/${cohort.cohortCode}/collections/${collectionId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.getByRole("button", { name: "แก้ไขรายการ" }).click();
      const editDialog = page.getByRole("alertdialog");
      await expect(editDialog.getByRole("heading", { name: "แก้ไขรายการเก็บเงิน" })).toBeVisible();
      await editDialog.getByLabel("หัวข้อรายการ").fill(draftTitle);
      await editDialog.getByLabel("เหตุผล (จำเป็น)").fill(draftReason);
      await editDialog.getByLabel("จำนวนเงินต่อคน (฿)").fill("125.50");

      const previewResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohort.cohortCode}/collections/${collectionId}/edit/preview`),
      );
      await editDialog.getByRole("button", { name: "ตรวจผลกระทบก่อนบันทึก" }).click();
      const previewResponse = await previewResponsePromise;
      expect(previewResponse.status()).toBe(200);
      await expect(editDialog.getByRole("heading", { name: "ยืนยันการแก้ไขรายการ?" })).toBeVisible();
      await expect(editDialog.getByRole("button", { name: "ยืนยันบันทึก" })).toBeEnabled();

      const commitResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "PUT" && response.url().endsWith(editPath),
      );
      await editDialog.getByRole("button", { name: "ยืนยันบันทึก" }).click();
      const commitResponse = await commitResponsePromise;
      expect(commitResponse.status()).toBe(409);
      await expect.poll(() => commitRequests).toBe(1);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: conflictMessage }).last()).toBeVisible();

      // The failed commit returns the dialog to the editable step while keeping the
      // in-memory draft. The administrator can load a fresh preview without losing work.
      await expect(editDialog.getByRole("heading", { name: "แก้ไขรายการเก็บเงิน" })).toBeVisible();
      await expect(editDialog.getByLabel("หัวข้อรายการ")).toHaveValue(draftTitle);
      await expect(editDialog.getByLabel("เหตุผล (จำเป็น)")).toHaveValue(draftReason);
      await expect(editDialog.getByLabel("จำนวนเงินต่อคน (฿)")).toHaveValue("125.50");
      const retryPreviewButton = editDialog.getByRole("button", { name: "ตรวจผลกระทบก่อนบันทึก" });
      await expect(retryPreviewButton).toBeEnabled();

      const retryPreviewResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohort.cohortCode}/collections/${collectionId}/edit/preview`),
      );
      await retryPreviewButton.click();
      const retryPreviewResponse = await retryPreviewResponsePromise;
      expect(retryPreviewResponse.status()).toBe(200);
      await expect(editDialog.getByRole("heading", { name: "ยืนยันการแก้ไขรายการ?" })).toBeVisible();
      await expect(editDialog.getByRole("button", { name: "ยืนยันบันทึก" })).toBeEnabled();
      await editDialog.getByRole("button", { name: "กลับไปแก้ข้อมูล" }).click();
      await expect(editDialog.getByLabel("หัวข้อรายการ")).toHaveValue(draftTitle);
      await expect(editDialog.getByLabel("เหตุผล (จำเป็น)")).toHaveValue(draftReason);
      await expect(editDialog.getByLabel("จำนวนเงินต่อคน (฿)")).toHaveValue("125.50");

      const afterCollection = await CollectionModel.findById(collectionId).lean();
      const afterPayment = await PaymentModel.findOne({ collectionId, groupId }).lean();
      expect(afterCollection).toMatchObject({
        title: beforeCollection.title,
        reason: beforeCollection.reason,
        amountPerMemberSatang: beforeCollection.amountPerMemberSatang,
        status: beforeCollection.status,
        pendingEdit: null,
        pendingEditAudit: null,
      });
      expect(afterCollection?.dueDate.getTime()).toBe(beforeCollection.dueDate.getTime());
      expect(afterPayment).toMatchObject({
        originalAmountSatang: beforePayment.originalAmountSatang,
        netAmountDueSatang: beforePayment.netAmountDueSatang,
        balanceAppliedSatang: beforePayment.balanceAppliedSatang,
        mutationRevision: beforePayment.mutationRevision,
        status: beforePayment.status,
        paidAmountSatang: beforePayment.paidAmountSatang,
      });
    } finally {
      await connectE2eDb();
      await PaymentModel.deleteMany({ collectionId, groupId });
      await CollectionModel.deleteOne({ _id: collectionId, groupId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });
});
