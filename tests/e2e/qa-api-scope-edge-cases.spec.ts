import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse, type BrowserContext } from "@playwright/test";
import {
  AuditLogModel,
  BillingCycleModel,
  CohortGroupModel,
  CollectionModel,
  MemberBalanceLedgerModel,
  NotificationJobModel,
  PaymentModel,
  TreasuryEntryModel,
  UserModel,
} from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const INVALID_ID = "not-an-object-id";

function expectRedirectError(
  response: APIResponse,
  pathname: string,
  error: string,
): void {
  expect(response.status()).toBe(303);
  const location = response.headers().location;
  expect(location).toBeTruthy();
  const url = new URL(location!, "http://localhost:3000");
  expect(url.pathname).toBe(pathname);
  expect(url.searchParams.get("error")).toBe(error);
}

async function expectJsonError(response: APIResponse, status: number): Promise<void> {
  expect(response.status()).toBe(status);
  const body = (await response.json()) as { error?: unknown };
  expect(body.error).toEqual(expect.any(String));
}

test.describe("QA: API scope and invalid-ID boundaries", () => {
  test.describe.configure({ mode: "serial" });

  test("rejects malformed cohort-admin IDs without mutating cohort records", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-qa-api-invalid-id-${randomUUID()}@ubu.ac.th`;
    let adminId = "";

    try {
      adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E invalid ID boundary admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const before = {
        audits: await AuditLogModel.countDocuments({ groupId: cohort.groupId }),
        billingCycles: await BillingCycleModel.countDocuments({ groupId: cohort.groupId }),
        notifications: await NotificationJobModel.countDocuments({ groupId: cohort.groupId }),
        payments: await PaymentModel.countDocuments({ groupId: cohort.groupId }),
        treasuryEntries: await TreasuryEntryModel.countDocuments({ groupId: cohort.groupId }),
      };

      const recompute = await context.request.post(
        `/api/admin/${cohort.cohortCode}/members/${INVALID_ID}/recompute-balance`,
        { maxRedirects: 0 },
      );
      expectRedirectError(recompute, `/admin/${cohort.cohortCode}/members/${INVALID_ID}`, "invalid-member");

      const editCycle = await context.request.post(
        `/api/admin/${cohort.cohortCode}/billing-cycles/${INVALID_ID}`,
        {
          form: {
            name: "E2E invalid cycle",
            collectionTitleTemplate: "E2E invalid cycle {{date}}",
            amountBaht: "100",
            intervalDays: "30",
            dueInDays: "7",
            description: "",
          },
          maxRedirects: 0,
        },
      );
      expectRedirectError(editCycle, `/admin/${cohort.cohortCode}/collections`, "not-found");

      const toggleCycle = await context.request.post(
        `/api/admin/${cohort.cohortCode}/billing-cycles/${INVALID_ID}/toggle-active`,
        { maxRedirects: 0 },
      );
      expectRedirectError(toggleCycle, `/admin/${cohort.cohortCode}/collections`, "not-found");

      const retryNotification = await context.request.post(
        `/api/admin/${cohort.cohortCode}/notifications/${INVALID_ID}/retry`,
        { maxRedirects: 0 },
      );
      expectRedirectError(retryNotification, `/admin/${cohort.cohortCode}/notifications`, "not-found");

      const voidTreasury = await context.request.post(
        `/api/admin/${cohort.cohortCode}/treasury/entries/${INVALID_ID}/void`,
        { data: { voidReason: "ไม่ควรมีผล" } },
      );
      await expectJsonError(voidTreasury, 400);

      const approvePayment = await context.request.post(
        `/api/admin/${cohort.cohortCode}/payments/${INVALID_ID}/approve`,
        { data: { slipSubmissionId: new mongoose.Types.ObjectId().toString(), paidAmountBaht: 1 } },
      );
      await expectJsonError(approvePayment, 404);

      const rejectPayment = await context.request.post(
        `/api/admin/${cohort.cohortCode}/payments/${INVALID_ID}/reject`,
        { data: { slipSubmissionId: new mongoose.Types.ObjectId().toString(), rejectionReason: "ไม่ควรมีผล" } },
      );
      await expectJsonError(rejectPayment, 404);

      const invalidBulkPayment = await context.request.post(
        `/api/admin/${cohort.cohortCode}/payments/bulk-approve`,
        { data: { paymentIds: [INVALID_ID], slipSubmissionIds: { [INVALID_ID]: INVALID_ID } } },
      );
      await expectJsonError(invalidBulkPayment, 400);

      const exportCollection = await context.request.get(
        `/api/admin/${cohort.cohortCode}/collections/${INVALID_ID}/export`,
      );
      await expectJsonError(exportCollection, 404);

      await expect.poll(() => AuditLogModel.countDocuments({ groupId: cohort.groupId })).toBe(before.audits);
      expect(await BillingCycleModel.countDocuments({ groupId: cohort.groupId })).toBe(before.billingCycles);
      expect(await NotificationJobModel.countDocuments({ groupId: cohort.groupId })).toBe(before.notifications);
      expect(await PaymentModel.countDocuments({ groupId: cohort.groupId })).toBe(before.payments);
      expect(await TreasuryEntryModel.countDocuments({ groupId: cohort.groupId })).toBe(before.treasuryEntries);
    } finally {
      await connectE2eDb();
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: adminId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(cohort.groupId) });
    }
  });

  test("denies a group admin from another cohort before touching target resources", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const source = await createRandomTestCohort();
    const target = await createRandomTestCohort();
    const adminEmail = `e2e-qa-api-cross-cohort-${randomUUID()}@ubu.ac.th`;
    const targetGroupId = new mongoose.Types.ObjectId(target.groupId);
    let adminId = "";
    let cycleId: mongoose.Types.ObjectId | null = null;
    let notificationId: mongoose.Types.ObjectId | null = null;
    let treasuryEntryId: mongoose.Types.ObjectId | null = null;

    try {
      adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E cross-cohort boundary admin",
        isGroupAdmin: true,
        cohortCode: source.cohortCode,
        groupId: source.groupId,
        status: "active",
      });

      await connectE2eDb();
      const cycle = await BillingCycleModel.create({
        groupId: targetGroupId,
        name: `E2E cross-cohort cycle ${randomUUID()}`,
        collectionTitleTemplate: "E2E cross-cohort {{date}}",
        amountSatang: 10_000,
        intervalDays: 30,
        startDate: new Date("2030-01-01T00:00:00.000Z"),
        dueInDays: 7,
        nextRunAt: new Date("2030-01-01T00:00:00.000Z"),
        active: true,
        createdBy: new mongoose.Types.ObjectId(adminId),
      });
      cycleId = cycle._id;

      const notification = await NotificationJobModel.create({
        groupId: targetGroupId,
        type: "admin_slip_submitted",
        status: "failed",
        recipientEmail: `e2e-cross-cohort-${randomUUID()}@example.test`,
        attempts: 3,
        maxAttempts: 3,
        lastError: "E2E target fixture",
      });
      notificationId = notification._id;

      const treasuryEntry = await TreasuryEntryModel.create({
        groupId: targetGroupId,
        entryType: "expense",
        title: `E2E cross-cohort treasury ${randomUUID()}`,
        amountSatang: 1_000,
        occurredOn: new Date("2030-01-01T00:00:00.000Z"),
        status: "active",
        createdBy: new mongoose.Types.ObjectId(adminId),
      });
      treasuryEntryId = treasuryEntry._id;

      const beforeAuditCounts = {
        source: await AuditLogModel.countDocuments({ groupId: source.groupId }),
        target: await AuditLogModel.countDocuments({ groupId: target.groupId }),
      };

      const toggleCycle = await context.request.post(
        `/api/admin/${target.cohortCode}/billing-cycles/${cycleId}/toggle-active`,
        { maxRedirects: 0 },
      );
      await expectJsonError(toggleCycle, 404);

      const retryNotification = await context.request.post(
        `/api/admin/${target.cohortCode}/notifications/${notificationId}/retry`,
        { maxRedirects: 0 },
      );
      await expectJsonError(retryNotification, 404);

      const voidTreasury = await context.request.post(
        `/api/admin/${target.cohortCode}/treasury/entries/${treasuryEntryId}/void`,
        { data: { voidReason: "ไม่ควรมีผลข้าม cohort" } },
      );
      await expectJsonError(voidTreasury, 404);

      const pendingSlipCount = await context.request.get(
        `/api/admin/${target.cohortCode}/pending-slip-count`,
      );
      await expectJsonError(pendingSlipCount, 404);

      expect(await BillingCycleModel.findById(cycleId).select("active").lean()).toMatchObject({ active: true });
      expect(await NotificationJobModel.findById(notificationId).select("status attempts lastError").lean()).toMatchObject({
        status: "failed",
        attempts: 3,
        lastError: "E2E target fixture",
      });
      expect(await TreasuryEntryModel.findById(treasuryEntryId).select("status voidedBy voidReason").lean()).toMatchObject({
        status: "active",
        voidedBy: null,
        voidReason: null,
      });
      expect(await AuditLogModel.countDocuments({ groupId: source.groupId })).toBe(beforeAuditCounts.source);
      expect(await AuditLogModel.countDocuments({ groupId: target.groupId })).toBe(beforeAuditCounts.target);
    } finally {
      await connectE2eDb();
      if (cycleId) await BillingCycleModel.deleteOne({ _id: cycleId, groupId: targetGroupId });
      if (notificationId) await NotificationJobModel.deleteOne({ _id: notificationId, groupId: targetGroupId });
      if (treasuryEntryId) await TreasuryEntryModel.deleteOne({ _id: treasuryEntryId, groupId: targetGroupId });
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: adminId });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(source.groupId) });
      await CohortGroupModel.deleteOne({ _id: targetGroupId });
    }
  });

  test("member credit API hides another member's payment and preserves both balances", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const source = await createRandomTestCohort();
    const target = await createRandomTestCohort();
    const sourceEmail = `e2e-qa-api-credit-source-${randomUUID()}@ubu.ac.th`;
    const targetEmail = `e2e-qa-api-credit-target-${randomUUID()}@ubu.ac.th`;
    const sourceName = "E2E source member";
    const targetName = "E2E target member";
    const sourceStudentId = randomTestStudentId(source.cohortCode);
    const targetStudentId = randomTestStudentId(target.cohortCode);
    const sourceRecordId = await createAvailableStudentRecord({ studentId: sourceStudentId, fullName: sourceName });
    const targetRecordId = await createAvailableStudentRecord({ studentId: targetStudentId, fullName: targetName });
    let collectionId: mongoose.Types.ObjectId | null = null;
    let paymentId: mongoose.Types.ObjectId | null = null;
    let sourceUserId: mongoose.Types.ObjectId | null = null;
    let targetUserId: mongoose.Types.ObjectId | null = null;

    try {
      await createActiveLinkedMember({ email: sourceEmail, name: sourceName, studentRecordId: sourceRecordId });
      await createActiveLinkedMember({ email: targetEmail, name: targetName, studentRecordId: targetRecordId });
      await connectE2eDb();
      const sourceMember = await UserModel.findOne({ email: sourceEmail }).lean();
      const targetMember = await UserModel.findOne({ email: targetEmail }).lean();
      if (!sourceMember || !targetMember) throw new Error("Credit scope fixtures were not created");
      sourceUserId = sourceMember._id;
      targetUserId = targetMember._id;

      const collection = await CollectionModel.create({
        groupId: new mongoose.Types.ObjectId(target.groupId),
        type: "urgent",
        title: `E2E credit scope ${randomUUID()}`,
        reason: "ทดสอบการซ่อนรายการข้ามสมาชิก",
        amountPerMemberSatang: 10_000,
        dueDate: new Date("2030-01-15T00:00:00.000Z"),
        status: "active",
        memberSnapshot: [{
          userId: targetMember._id,
          studentRecordId: new mongoose.Types.ObjectId(targetRecordId),
          studentId: targetStudentId,
          name: targetName,
        }],
      });
      collectionId = collection._id;

      const payment = await PaymentModel.create({
        groupId: new mongoose.Types.ObjectId(target.groupId),
        collectionId: collection._id,
        userId: targetMember._id,
        studentRecordId: new mongoose.Types.ObjectId(targetRecordId),
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "unpaid",
      });
      paymentId = payment._id;

      await loginAs(context, {
        email: sourceEmail,
        name: sourceName,
        studentRecordId: sourceRecordId,
        cohortCode: source.cohortCode,
        groupId: source.groupId,
        status: "active",
      });

      const beforePayment = await PaymentModel.findById(paymentId).lean();
      const beforeTarget = await UserModel.findById(targetUserId).select("balanceSatang pendingBalanceEntry").lean();
      const beforeSource = await UserModel.findById(sourceUserId).select("balanceSatang pendingBalanceEntry").lean();
      const beforeSourceLedger = await MemberBalanceLedgerModel.countDocuments({ userId: sourceUserId });

      const invalidPayment = await context.request.post(
        `/api/member/payments/${INVALID_ID}/apply-credit`,
        { data: {} },
      );
      await expectJsonError(invalidPayment, 404);

      const crossMemberPayment = await context.request.post(
        `/api/member/payments/${paymentId}/apply-credit`,
        { data: {} },
      );
      await expectJsonError(crossMemberPayment, 404);

      expect(await PaymentModel.findById(paymentId).lean()).toMatchObject({
        status: beforePayment?.status,
        netAmountDueSatang: beforePayment?.netAmountDueSatang,
        balanceAppliedSatang: beforePayment?.balanceAppliedSatang,
        mutationRevision: beforePayment?.mutationRevision,
      });
      expect(await UserModel.findById(targetUserId).select("balanceSatang pendingBalanceEntry").lean()).toMatchObject({
        balanceSatang: beforeTarget?.balanceSatang,
        pendingBalanceEntry: beforeTarget?.pendingBalanceEntry,
      });
      expect(await UserModel.findById(sourceUserId).select("balanceSatang pendingBalanceEntry").lean()).toMatchObject({
        balanceSatang: beforeSource?.balanceSatang,
        pendingBalanceEntry: beforeSource?.pendingBalanceEntry,
      });
      expect(await MemberBalanceLedgerModel.countDocuments({ userId: sourceUserId })).toBe(beforeSourceLedger);
    } finally {
      await connectE2eDb();
      if (paymentId) await PaymentModel.deleteOne({ _id: paymentId });
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId });
      await deleteMockUser(sourceEmail);
      await deleteMockUser(targetEmail);
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(source.groupId) });
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(target.groupId) });
    }
  });

  test("system group-admin API rejects invalid group IDs and non-Super mutations without writes", async ({
    context,
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const cohort = await createRandomTestCohort();
    const memberEmail = `e2e-qa-api-system-member-${randomUUID()}@ubu.ac.th`;
    const studentId = randomTestStudentId(cohort.cohortCode);
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: "E2E system API member" });
    let superContext: BrowserContext | null = null;

    try {
      await createActiveLinkedMember({ email: memberEmail, name: "E2E system API member", studentRecordId });
      const memberId = await loginAs(context, {
        email: memberEmail,
        name: "E2E system API member",
        studentRecordId,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const beforeMember = await UserModel.findById(memberId).select("isGroupAdmin").lean();
      const beforeAuditCount = await AuditLogModel.countDocuments({ groupId: cohort.groupId });

      const memberGet = await context.request.get("/api/admin/system/admins/groups?groupId=not-an-object-id");
      await expectJsonError(memberGet, 403);

      const memberPost = await context.request.post("/api/admin/system/admins/groups", {
        data: { userId: memberId, enabled: true },
      });
      await expectJsonError(memberPost, 403);

      superContext = await browser.newContext();
      await loginAs(superContext, {
        email: `e2e-qa-api-system-super-${randomUUID()}@ubu.ac.th`,
        name: "E2E system API super admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      const superGet = await superContext.request.get("/api/admin/system/admins/groups?groupId=not-an-object-id");
      await expectJsonError(superGet, 404);

      const malformedPost = await superContext.request.post("/api/admin/system/admins/groups", {
        data: { userId: memberId },
      });
      await expectJsonError(malformedPost, 400);

      expect(await UserModel.findById(memberId).select("isGroupAdmin").lean()).toMatchObject({
        isGroupAdmin: beforeMember?.isGroupAdmin,
      });
      expect(await AuditLogModel.countDocuments({ groupId: cohort.groupId })).toBe(beforeAuditCount);
    } finally {
      if (superContext) await superContext.close();
      await connectE2eDb();
      await deleteMockUser(memberEmail);
      await UserModel.deleteMany({
        isMockUser: true,
        email: /^e2e-qa-api-system-super-/,
      });
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(cohort.groupId) });
    }
  });
});
