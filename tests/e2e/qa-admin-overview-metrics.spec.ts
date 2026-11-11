import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import {
  CohortGroupModel,
  CollectionModel,
  PaymentModel,
  StudentRecordModel,
  TreasuryEntryModel,
  UserModel,
} from "@/lib/db/models";
import { formatBaht } from "@/lib/validation/amount";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

type CohortFixture = { cohortCode: string; groupId: string };
type MemberFixture = { userId: mongoose.Types.ObjectId; studentRecordId: mongoose.Types.ObjectId };

async function createOverviewMember(cohort: CohortFixture, email: string, name: string): Promise<MemberFixture> {
  const studentRecordId = await createAvailableStudentRecord({
    studentId: randomTestStudentId(cohort.cohortCode),
    fullName: name,
  });
  await createActiveLinkedMember({ email, name, studentRecordId });
  const user = await UserModel.findOne({ email }).select("_id").lean();
  if (!user) throw new Error(`Could not create overview member ${email}`);
  return {
    userId: user._id,
    studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
  };
}

async function readVisibleOverviewMetrics(page: import("@playwright/test").Page, cohortCode: string): Promise<string[]> {
  const link = page.locator(`#active-cohort-ledger a[href="/admin/${cohortCode}"]:visible`);
  await expect(link).toHaveCount(1);
  return link.evaluate((anchor) => {
    const row = anchor.closest("tr");
    if (row) {
      return Array.from(row.querySelectorAll(":scope > td"), (cell) => cell.textContent?.trim() ?? "").slice(1, 6);
    }

    const card = anchor.closest('[data-slot="row-card"]');
    if (!card) throw new Error("The visible cohort link is not inside an overview row or card");
    return ["สมาชิก", "รายการที่เปิด", "สลิปรอตรวจ", "ยอดค้างสุทธิ", "ยอดกองกลาง"].map((label) => {
      const labelElement = Array.from(card.querySelectorAll("p")).find((paragraph) => paragraph.textContent?.trim() === label);
      return labelElement?.nextElementSibling?.textContent?.trim() ?? "";
    });
  });
}

test.describe("QA: Super-admin overview aggregates real cohort data", () => {
  test("shows correct member, collection, review, outstanding, and treasury totals without cross-cohort leakage", async ({ page, context }) => {
    test.setTimeout(90_000);
    const first = await createRandomTestCohort();
    const second = await createRandomTestCohort();
    const groupIds = [new mongoose.Types.ObjectId(first.groupId), new mongoose.Types.ObjectId(second.groupId)];
    const adminEmail = `e2e-overview-metrics-admin-${randomUUID()}@ubu.ac.th`;
    const firstMemberEmails = [0, 1, 2].map((index) => `e2e-overview-a-${index}-${randomUUID()}@ubu.ac.th`);
    const unlinkedEmail = `e2e-overview-unlinked-${randomUUID()}@ubu.ac.th`;
    const secondMemberEmail = `e2e-overview-b-${randomUUID()}@ubu.ac.th`;
    const emails = [adminEmail, ...firstMemberEmails, unlinkedEmail, secondMemberEmail];
    const token = randomUUID();

    try {
      const adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E Overview Metrics Admin",
        isSuperAdmin: true,
        cohortCode: first.cohortCode,
        status: "active",
      });
      await connectE2eDb();

      const [firstUnpaid, firstReview, firstPaid] = await Promise.all(firstMemberEmails.map((email, index) => (
        createOverviewMember(first, email, `E2E Overview A ${index}`)
      )));
      await createOverviewMember(second, secondMemberEmail, "E2E Overview B");
      await UserModel.create({
        googleId: `mock-${unlinkedEmail}`,
        email: unlinkedEmail,
        name: "E2E Overview Active Unlinked",
        groupId: groupIds[0],
        status: "active",
        studentRecordId: null,
        isMockUser: true,
      });

      await CohortGroupModel.updateOne(
        { _id: groupIds[0] },
        { $set: { "settings.treasuryOpeningBalanceSatang": 50_000 } },
      );
      await CohortGroupModel.updateOne(
        { _id: groupIds[1] },
        { $set: { "settings.treasuryOpeningBalanceSatang": 100_000 } },
      );

      const activeCollection = await CollectionModel.create({
        groupId: groupIds[0],
        type: "urgent",
        title: `E2E overview active ${token}`,
        reason: "ตรวจยอดภาพรวมรุ่นที่เปิดใช้งาน",
        amountPerMemberSatang: 10_000,
        dueDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [],
      });
      const completedCollection = await CollectionModel.create({
        groupId: groupIds[0],
        type: "urgent",
        title: `E2E overview completed ${token}`,
        reason: "ยืนยันว่ารายการปิดแล้วไม่เพิ่มยอดค้าง",
        amountPerMemberSatang: 5_000,
        dueDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
        status: "completed",
        memberSnapshot: [],
      });
      const cancelledCollection = await CollectionModel.create({
        groupId: groupIds[0],
        type: "urgent",
        title: `E2E overview cancelled ${token}`,
        reason: "ยืนยันว่าใบยกเลิกไม่อยู่ในคิวตรวจ",
        amountPerMemberSatang: 2_000,
        dueDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
        status: "cancelled",
        memberSnapshot: [],
      });
      const secondCollection = await CollectionModel.create({
        groupId: groupIds[1],
        type: "urgent",
        title: `E2E overview second cohort ${token}`,
        reason: "ตรวจการแยกยอดข้ามรุ่น",
        amountPerMemberSatang: 6_000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [],
      });

      await PaymentModel.create([
        {
          groupId: groupIds[0], collectionId: activeCollection._id, userId: firstUnpaid.userId,
          studentRecordId: firstUnpaid.studentRecordId, originalAmountSatang: 10_000,
          netAmountDueSatang: 10_000, status: "unpaid",
        },
        {
          groupId: groupIds[0], collectionId: activeCollection._id, userId: firstReview.userId,
          studentRecordId: firstReview.studentRecordId, originalAmountSatang: 4_000,
          netAmountDueSatang: 4_000, status: "pending_review",
        },
        {
          groupId: groupIds[0], collectionId: activeCollection._id, userId: firstPaid.userId,
          studentRecordId: firstPaid.studentRecordId, originalAmountSatang: 3_000,
          netAmountDueSatang: 3_000, paidAmountSatang: 3_000, status: "paid",
        },
        {
          groupId: groupIds[0], collectionId: completedCollection._id, userId: firstPaid.userId,
          studentRecordId: firstPaid.studentRecordId, originalAmountSatang: 5_000,
          netAmountDueSatang: 5_000, paidAmountSatang: 5_000, status: "paid",
        },
        {
          groupId: groupIds[0], collectionId: cancelledCollection._id, userId: firstReview.userId,
          studentRecordId: firstReview.studentRecordId, originalAmountSatang: 2_000,
          netAmountDueSatang: 2_000, status: "pending_review",
        },
        {
          groupId: groupIds[1], collectionId: secondCollection._id, userId: (await UserModel.findOne({ email: secondMemberEmail }).select("_id").lean())!._id,
          studentRecordId: new mongoose.Types.ObjectId((await StudentRecordModel.findOne({ groupId: groupIds[1], status: "linked" }).select("_id").lean())!._id),
          originalAmountSatang: 6_000, netAmountDueSatang: 6_000, status: "unpaid",
        },
      ]);

      const createdBy = new mongoose.Types.ObjectId(adminId);
      await TreasuryEntryModel.create([
        {
          groupId: groupIds[0], entryType: "income", title: `E2E overview income ${token}`,
          amountSatang: 4_000, occurredOn: new Date(), createdBy, status: "active",
        },
        {
          groupId: groupIds[0], entryType: "expense", title: `E2E overview expense ${token}`,
          amountSatang: 1_500, occurredOn: new Date(), createdBy, status: "active",
        },
        {
          groupId: groupIds[0], entryType: "income", title: `E2E overview voided ${token}`,
          amountSatang: 9_000, occurredOn: new Date(), createdBy, status: "voided",
        },
        {
          groupId: groupIds[1], entryType: "expense", title: `E2E overview other expense ${token}`,
          amountSatang: 2_000, occurredOn: new Date(), createdBy, status: "active",
        },
      ]);

      await page.goto("/admin");
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", level: 1 })).toBeVisible();

      const firstMetrics = await readVisibleOverviewMetrics(page, first.cohortCode);
      expect(firstMetrics.slice(0, 3)).toEqual(["3", "1", "1"]);
      expect(firstMetrics[3]).toContain(formatBaht(14_000));
      expect(firstMetrics[4]).toContain(formatBaht(60_500));

      const secondMetrics = await readVisibleOverviewMetrics(page, second.cohortCode);
      expect(secondMetrics.slice(0, 3)).toEqual(["1", "1", "0"]);
      expect(secondMetrics[3]).toContain(formatBaht(6_000));
      expect(secondMetrics[4]).toContain(formatBaht(98_000));
    } finally {
      await connectE2eDb();
      await deleteMockUser(adminEmail);
      await Promise.all(emails.filter((email) => email !== adminEmail).map((email) => deleteMockUser(email)));
      await PaymentModel.deleteMany({ groupId: { $in: groupIds } });
      await CollectionModel.deleteMany({ groupId: { $in: groupIds } });
      await TreasuryEntryModel.deleteMany({ groupId: { $in: groupIds } });
      await StudentRecordModel.deleteMany({ groupId: { $in: groupIds } });
      await CohortGroupModel.deleteMany({ _id: { $in: groupIds } });
    }
  });
});
