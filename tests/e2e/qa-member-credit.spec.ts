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
import { createAvailableStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser, setUserBalance } from "./helpers/billing";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

test.describe("QA member credit payment", () => {
  test("member can cancel credit confirmation, then spend credit and retain it after refresh", async ({ page, context }) => {
    test.setTimeout(90_000);

    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const memberEmail = `e2e-qa-credit-${randomUUID()}@ubu.ac.th`;
    const memberName = "สมาชิกทดสอบใช้เครดิต";
    const title = `E2E Member Credit ${randomUUID()}`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });

    await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
    await connectE2eDb();
    const member = await UserModel.findOne({ email: memberEmail.toLowerCase() }).lean();
    if (!member?.groupId || !member.studentRecordId) throw new Error("Credit fixture member was not linked");

    const groupId = new mongoose.Types.ObjectId(String(member.groupId));
    const recordId = new mongoose.Types.ObjectId(String(member.studentRecordId));
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title,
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
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: member._id,
      studentRecordId: recordId,
      originalAmountSatang: 10_000,
      netAmountDueSatang: 10_000,
      status: "unpaid",
    });

    // Keep the fixture's starting credit represented in both the cache and its ledger.
    await setUserBalance(memberEmail, 15_000);
    await MemberBalanceLedgerModel.create({
      groupId,
      userId: member._id,
      studentRecordId: recordId,
      sourceType: "admin_adjustment",
      amountDeltaSatang: 15_000,
      balanceAfterSatang: 15_000,
      reason: "QA member credit fixture",
    });

    try {
      await loginAs(context, {
        email: memberEmail,
        name: memberName,
        status: "active",
        studentRecordId,
        cohortCode: cohort.cohortCode,
      });
      await page.goto(`/payments/${payment._id}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: title })).toBeVisible();

      const useCreditButton = page.getByRole("button", { name: /^ใช้เครดิต/ });
      await expect(useCreditButton).toHaveCount(1);
      await expect(useCreditButton).toBeVisible();

      // Opening and cancelling the confirmation must not reserve credit or mutate the bill.
      await useCreditButton.click();
      const confirmation = page.locator("p").filter({ hasText: "ยืนยันใช้เครดิต" });
      await expect(confirmation).toBeVisible();
      await expect(page.getByRole("button", { name: "ยืนยัน" })).toBeVisible();
      await page.getByRole("button", { name: "ยกเลิก" }).click();
      await expect(confirmation).toHaveCount(0);
      await expect(useCreditButton).toBeVisible();

      const afterCancelPayment = await PaymentModel.findById(payment._id).lean();
      const afterCancelUser = await UserModel.findById(member._id).lean();
      const afterCancelLedger = await MemberBalanceLedgerModel.find({ userId: member._id }).lean();
      expect(afterCancelPayment).toMatchObject({
        status: "unpaid",
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        balanceAppliedSatang: 0,
      });
      expect(afterCancelUser?.balanceSatang).toBe(15_000);
      expect(afterCancelLedger).toHaveLength(1);
      expect(afterCancelLedger[0]).toMatchObject({
        sourceType: "admin_adjustment",
        amountDeltaSatang: 15_000,
        balanceAfterSatang: 15_000,
      });

      // Confirm through the rendered payment page and verify the real API response.
      await useCreditButton.click();
      await expect(confirmation).toBeVisible();
      const applyResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().includes(`/api/member/payments/${payment._id}/apply-credit`)
      );
      await page.getByRole("button", { name: "ยืนยัน" }).click();
      const applyResponse = await applyResponsePromise;
      expect(applyResponse.status()).toBe(200);
      await expect(applyResponse.json()).resolves.toMatchObject({
        ok: true,
        creditAppliedSatang: 10_000,
        netAmountDueSatang: 0,
        balanceAfterSatang: 5_000,
        fullyCovered: true,
      });
      await expect(page.getByRole("button", { name: "ใช้เครดิตเรียบร้อย" })).toBeVisible();
      await expect(page.getByRole("button", { name: "ใช้เครดิตเรียบร้อย" })).toBeDisabled();

      // A fresh server render must show the settled payment and no longer offer credit.
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByText("จ่ายด้วยเครดิต", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /^ใช้เครดิต/ })).toHaveCount(0);

      const persistedPayment = await PaymentModel.findById(payment._id).lean();
      const persistedUser = await UserModel.findById(member._id).lean();
      const persistedLedger = await MemberBalanceLedgerModel.find({ userId: member._id }).sort({ createdAt: 1 }).lean();
      const creditLedger = persistedLedger.find((entry) => String(entry.paymentId) === String(payment._id));
      expect(persistedPayment).toMatchObject({
        status: "paid_by_credit",
        originalAmountSatang: 10_000,
        netAmountDueSatang: 0,
        balanceAppliedSatang: 10_000,
        paidAmountSatang: 0,
      });
      expect(persistedUser?.balanceSatang).toBe(5_000);
      expect(persistedUser?.pendingBalanceEntry).toBeNull();
      expect(persistedLedger).toHaveLength(2);
      expect(creditLedger).toMatchObject({
        groupId,
        userId: member._id,
        studentRecordId: recordId,
        sourceType: "credit_applied",
        collectionId: collection._id,
        paymentId: payment._id,
        amountDeltaSatang: -10_000,
        balanceAfterSatang: 5_000,
      });
    } finally {
      await connectE2eDb();
      await MemberBalanceLedgerModel.deleteMany({ userId: member._id });
      await PaymentModel.deleteOne({ _id: payment._id });
      await CollectionModel.deleteOne({ _id: collection._id });
      await deleteMockUser(memberEmail);
    }
  });
});
