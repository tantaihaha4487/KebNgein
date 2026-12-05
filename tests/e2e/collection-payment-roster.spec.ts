import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { CollectionModel, PaymentModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

test("collection payment roster filters loaded rows by member and status", async ({ page, context }) => {
  const cohort = await createRandomTestCohort();
  const adminEmail = `e2e-collection-roster-${randomUUID()}@ubu.ac.th`;
  const token = randomUUID();
  const groupId = new mongoose.Types.ObjectId(cohort.groupId);
  const members = [
    { name: `E2E Roster Pending ${token}`, studentId: randomTestStudentId(cohort.cohortCode), status: "pending_review" as const },
    { name: `E2E Roster Unpaid ${token}`, studentId: randomTestStudentId(cohort.cohortCode), status: "unpaid" as const },
  ].map((member) => ({
    ...member,
    userId: new mongoose.Types.ObjectId(),
    studentRecordId: new mongoose.Types.ObjectId(),
  }));
  const collection = await CollectionModel.create({
    groupId,
    type: "urgent",
    title: `E2E Roster ${token}`,
    amountPerMemberSatang: 5000,
    dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    status: "active",
    memberSnapshot: members.map(({ name, studentId, userId, studentRecordId }) => ({ name, studentId, userId, studentRecordId })),
  });
  const payments = await PaymentModel.insertMany(members.map((member) => ({
    groupId,
    collectionId: collection._id,
    userId: member.userId,
    studentRecordId: member.studentRecordId,
    originalAmountSatang: 5000,
    netAmountDueSatang: 5000,
    status: member.status,
  })));

  try {
    await loginAs(context, { email: adminEmail, name: "E2E Collection Roster", isSuperAdmin: true, status: "active" });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/admin/${cohort.cohortCode}/collections/${collection._id}`);
      const originalUrl = page.url();
      const search = page.getByLabel("ค้นหาสมาชิก");
      const status = page.getByLabel("สถานะการจ่าย", { exact: true });
      const resultCount = page.locator("[data-filtered-payment-count]");
      const visiblePaymentRow = (id: string) => page.locator(`[data-payment-row-id="${id}"]:visible`);

      await expect(resultCount).toHaveAttribute("data-filtered-payment-count", "2");
      await search.fill(members[0].name);
      await expect(resultCount).toHaveAttribute("data-filtered-payment-count", "1");
      await expect(visiblePaymentRow(String(payments[0]._id))).toBeVisible();
      await expect(visiblePaymentRow(String(payments[1]._id))).toHaveCount(0);
      expect(page.url()).toBe(originalUrl);

      await search.fill("");
      await status.selectOption("pending_review");
      await expect(resultCount).toHaveAttribute("data-filtered-payment-count", "1");
      await expect(visiblePaymentRow(String(payments[0]._id))).toBeVisible();
      await expect(visiblePaymentRow(String(payments[1]._id))).toHaveCount(0);

      await status.selectOption("all");
      await search.fill(`no-match-${token}`);
      await expect(resultCount).toHaveAttribute("data-filtered-payment-count", "0");
      await page.getByRole("button", { name: /ล้างตัวกรอง/ }).click();
      await expect(resultCount).toHaveAttribute("data-filtered-payment-count", "2");
    }
  } finally {
    await connectE2eDb();
    await PaymentModel.deleteMany({ _id: { $in: payments.map(({ _id }) => _id) }, groupId });
    await CollectionModel.deleteOne({ _id: collection._id, groupId });
    await deleteMockUser(adminEmail);
  }
});
