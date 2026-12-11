import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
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

test.describe("QA: member dashboard disclosure keyboard coverage", () => {
  test("expands and collapses paid and balance history with the keyboard", async ({ page, context }) => {
    test.setTimeout(90_000);

    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const email = `e2e-qa-dashboard-disclosures-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: "E2E Dashboard Disclosure Member",
    });
    const paidTitles = Array.from(
      { length: 4 },
      (_, index) => `E2E dashboard paid disclosure ${index + 1} ${randomUUID()}`,
    );
    const collectionIds: mongoose.Types.ObjectId[] = [];
    const paymentIds: mongoose.Types.ObjectId[] = [];

    try {
      await createActiveLinkedMember({
        email,
        name: "E2E Dashboard Disclosure Member",
        studentRecordId,
      });

      await connectE2eDb();
      const member = await UserModel.findOne({ email: email.toLowerCase(), isMockUser: true }).lean();
      if (!member?.groupId || !member.studentRecordId) {
        throw new Error("Dashboard disclosure member was not linked");
      }

      const groupId = new mongoose.Types.ObjectId(String(member.groupId));
      const recordId = new mongoose.Types.ObjectId(String(member.studentRecordId));
      const now = Date.now();

      for (const [index, title] of paidTitles.entries()) {
        const collection = await CollectionModel.create({
          groupId,
          type: "urgent",
          title,
          amountPerMemberSatang: 10_000,
          dueDate: new Date(now - (index + 1) * 24 * 60 * 60 * 1000),
          status: "completed",
          memberSnapshot: [{
            userId: member._id,
            studentRecordId: recordId,
            studentId,
            name: "E2E Dashboard Disclosure Member",
          }],
        });
        collectionIds.push(collection._id);

        const payment = await PaymentModel.create({
          groupId,
          collectionId: collection._id,
          userId: member._id,
          studentRecordId: recordId,
          originalAmountSatang: 10_000,
          netAmountDueSatang: 10_000,
          paidAmountSatang: 10_000,
          status: "paid",
        });
        paymentIds.push(payment._id);
      }

      await MemberBalanceLedgerModel.create({
        groupId,
        userId: member._id,
        studentRecordId: recordId,
        sourceType: "admin_adjustment",
        amountDeltaSatang: 2_000,
        balanceAfterSatang: 2_000,
        reason: "E2E dashboard disclosure keyboard coverage",
      });

      await loginAs(context, {
        email,
        name: "E2E Dashboard Disclosure Member",
        status: "active",
        studentRecordId,
        cohortCode: cohort.cohortCode,
      });
      await page.goto("/dashboard", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();

      const paidHistory = page.locator("details").filter({ hasText: "ดูทั้งหมด" });
      await expect(paidHistory).toHaveCount(1);
      const paidSummary = paidHistory.locator("summary");
      const extraPaidPayment = page.getByRole("link").filter({ hasText: paidTitles[3] });
      const isOpen = (details: typeof paidHistory) =>
        details.evaluate((element) => (element as HTMLDetailsElement).open);

      await expect(paidSummary).toBeVisible();
      await expect(paidHistory).not.toHaveAttribute("open", "");
      await expect(extraPaidPayment).toBeHidden();
      await paidSummary.focus();
      await expect(paidSummary).toBeFocused();

      await page.keyboard.press("Enter");
      await expect.poll(() => isOpen(paidHistory)).toBe(true);
      await expect(paidHistory).toHaveAttribute("open", "");
      await expect(extraPaidPayment).toBeVisible();

      await page.keyboard.press("Enter");
      await expect.poll(() => isOpen(paidHistory)).toBe(false);
      await expect(paidHistory).not.toHaveAttribute("open", "");
      await expect(extraPaidPayment).toBeHidden();

      const balanceHistory = page.locator("details[data-balance-history]");
      const balanceSummary = balanceHistory.locator("summary");
      const balanceEntry = balanceHistory.getByText("แอดมินปรับยอด", { exact: true });
      const isBalanceOpen = () =>
        balanceHistory.evaluate((element) => (element as HTMLDetailsElement).open);

      await expect(balanceHistory).toHaveCount(1);
      await expect(balanceHistory).not.toHaveAttribute("open", "");
      await expect(balanceEntry).toBeHidden();
      await balanceSummary.focus();
      await expect(balanceSummary).toBeFocused();

      await page.keyboard.press("Space");
      await expect.poll(isBalanceOpen).toBe(true);
      await expect(balanceHistory).toHaveAttribute("open", "");
      await expect(balanceEntry).toBeVisible();

      await page.keyboard.press("Space");
      await expect.poll(isBalanceOpen).toBe(false);
      await expect(balanceHistory).not.toHaveAttribute("open", "");
      await expect(balanceEntry).toBeHidden();
    } finally {
      await connectE2eDb();
      if (paymentIds.length > 0) await PaymentModel.deleteMany({ _id: { $in: paymentIds } });
      if (collectionIds.length > 0) await CollectionModel.deleteMany({ _id: { $in: collectionIds } });
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });
});
