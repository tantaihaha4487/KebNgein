import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("QA: remaining onboarding and member navigation", () => {
  test("a rejected member can retry a matching student ID and become active", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const email = `e2e-qa-rejected-match-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: "E2E Rejected Retry Member",
    });
    let userId = "";

    try {
      userId = await loginAs(context, {
        email,
        name: "E2E Rejected Retry Member",
        status: "onboarding",
        cohortCode: cohort.cohortCode,
      });
      await page.goto("/onboarding", { waitUntil: "commit" });
      await page.getByRole("checkbox", {
        name: "ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น",
      }).check();
      await page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" }).click();
      await expect(page).toHaveURL(/\/onboarding\/student-id$/);

      // Keep the consent and a disposable rejected state in the test database,
      // then exercise the actual rejected-page retry form in the browser.
      await connectE2eDb();
      await UserModel.updateOne(
        { _id: userId, isMockUser: true },
        { $set: { status: "rejected", rejectionReason: "ทดสอบการส่งรหัสใหม่" } },
      );
      await page.goto("/onboarding/rejected", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "คำขอไม่ผ่าน", level: 1 })).toBeVisible();
      await expect(page.getByText("เหตุผล: ทดสอบการส่งรหัสใหม่", { exact: true })).toBeVisible();

      const studentIdInput = page.getByLabel("รหัสนักศึกษา");
      await studentIdInput.fill(studentId);
      await page.getByRole("button", { name: "ส่งอีกครั้ง" }).click();

      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();

      const linkedUser = await UserModel.findById(userId, { status: 1, studentRecordId: 1, groupId: 1 }).lean();
      expect(linkedUser?.status).toBe("active");
      expect(String(linkedUser?.studentRecordId)).toBe(studentRecordId);
      expect(String(linkedUser?.groupId)).toBe(cohort.groupId);
    } finally {
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });

  test("member payment detail back link returns to the dashboard", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const email = `e2e-qa-payment-back-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: "E2E Payment Back Member",
    });
    let paymentId: mongoose.Types.ObjectId | null = null;
    let collectionId: mongoose.Types.ObjectId | null = null;

    try {
      await createActiveLinkedMember({
        email,
        name: "E2E Payment Back Member",
        studentRecordId,
      });
      await connectE2eDb();
      const member = await UserModel.findOne({ email: email.toLowerCase(), isMockUser: true }).lean();
      if (!member?.groupId || !member.studentRecordId) throw new Error("Payment-back member was not linked");

      const groupId = new mongoose.Types.ObjectId(String(member.groupId));
      const recordId = new mongoose.Types.ObjectId(String(member.studentRecordId));
      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title: `E2E QA payment back ${randomUUID()}`,
        amountPerMemberSatang: 10_000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{
          userId: member._id,
          studentRecordId: recordId,
          studentId,
          name: "E2E Payment Back Member",
        }],
      });
      collectionId = collection._id;
      const payment = await PaymentModel.create({
        groupId,
        collectionId,
        userId: member._id,
        studentRecordId: recordId,
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "unpaid",
      });
      paymentId = payment._id;

      await loginAs(context, {
        email,
        name: "E2E Payment Back Member",
        status: "active",
        studentRecordId,
        cohortCode: cohort.cohortCode,
      });
      await page.goto(`/payments/${paymentId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: collection.title, level: 1 })).toBeVisible();

      const backLink = page.getByRole("link", { name: "กลับหน้าหลัก" });
      await expect(backLink).toHaveAttribute("href", "/dashboard");
      await backLink.click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();
    } finally {
      await connectE2eDb();
      if (paymentId) await PaymentModel.deleteOne({ _id: paymentId });
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId });
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });
});
