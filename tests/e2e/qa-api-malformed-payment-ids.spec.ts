import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  AuditLogModel,
  CollectionModel,
  CohortGroupModel,
  MemberBalanceLedgerModel,
  PaymentModel,
  StudentRecordModel,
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

async function expectNotFound(response: { status(): number; json(): Promise<unknown> }, label: string): Promise<void> {
  expect(response.status(), label).toBe(404);
  const body = (await response.json()) as { error?: unknown };
  expect(body.error, label).toEqual(expect.any(String));
}

async function readMutationSnapshot(input: {
  groupId: string;
  paymentId: mongoose.Types.ObjectId;
  memberId: mongoose.Types.ObjectId;
}): Promise<{
  paymentCount: number;
  payment: unknown;
  collection: unknown;
  ledgerCount: number;
  auditCount: number;
  member: unknown;
}> {
  const [paymentCount, payment, collection, ledgerCount, auditCount, member] = await Promise.all([
    PaymentModel.countDocuments({ groupId: input.groupId }),
    PaymentModel.findById(input.paymentId)
      .select("-_id status balanceAppliedSatang mutationRevision paidAmountSatang netAmountDueSatang")
      .lean(),
    PaymentModel.findById(input.paymentId).select("collectionId").lean().then(async (currentPayment) =>
      currentPayment
        ? CollectionModel.findById(currentPayment.collectionId)
          .select("-_id status")
          .lean()
        : null,
    ),
    MemberBalanceLedgerModel.countDocuments({ groupId: input.groupId }),
    AuditLogModel.countDocuments({ groupId: input.groupId }),
    UserModel.findById(input.memberId).select("-_id balanceSatang balanceRevision pendingBalanceEntry").lean(),
  ]);

  return { paymentCount, payment, collection, ledgerCount, auditCount, member };
}

test.describe("QA: malformed payment IDs are safe no-op boundaries", () => {
  test.describe.configure({ mode: "serial" });

  test("returns 404 for admin decisions and member credit without payment, ledger, or audit writes", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-qa-malformed-payment-admin-${token}@ubu.ac.th`;
    const memberEmail = `e2e-qa-malformed-payment-member-${token}@ubu.ac.th`;
    const memberName = "E2E malformed payment member";
    const memberStudentId = randomTestStudentId(cohort.cohortCode);
    let memberRecordId = "";
    let memberId: mongoose.Types.ObjectId | null = null;
    let collectionId: mongoose.Types.ObjectId | null = null;
    let paymentId: mongoose.Types.ObjectId | null = null;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E malformed payment admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      memberRecordId = await createAvailableStudentRecord({
        studentId: memberStudentId,
        fullName: memberName,
        rosterEmail: memberEmail,
      });
      await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId: memberRecordId });

      await connectE2eDb();
      const member = await UserModel.findOne({ email: memberEmail.toLowerCase() }).lean();
      if (!member?.groupId || !member.studentRecordId) throw new Error("Malformed payment member fixture was not linked");
      memberId = member._id;

      const groupId = new mongoose.Types.ObjectId(cohort.groupId);
      const recordId = new mongoose.Types.ObjectId(memberRecordId);
      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title: `E2E malformed payment ${token}`,
        amountPerMemberSatang: 10_000,
        dueDate: new Date("2030-01-15T00:00:00.000Z"),
        status: "active",
        memberSnapshot: [{
          userId: member._id,
          studentRecordId: recordId,
          studentId: memberStudentId,
          name: memberName,
        }],
      });
      collectionId = collection._id;

      const payment = await PaymentModel.create({
        groupId,
        collectionId: collection._id,
        userId: member._id,
        studentRecordId: recordId,
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "unpaid",
      });
      paymentId = payment._id;

      const beforeAdmin = await readMutationSnapshot({ groupId: cohort.groupId, paymentId, memberId: member._id });

      const approve = await context.request.post(
        `/api/admin/${cohort.cohortCode}/payments/${INVALID_ID}/approve`,
        { data: { slipSubmissionId: new mongoose.Types.ObjectId().toString(), paidAmountBaht: 100 } },
      );
      await expectNotFound(approve, "malformed admin approve payment ID");

      const reject = await context.request.post(
        `/api/admin/${cohort.cohortCode}/payments/${INVALID_ID}/reject`,
        { data: { slipSubmissionId: new mongoose.Types.ObjectId().toString(), rejectionReason: "ไม่ควรมีผล" } },
      );
      await expectNotFound(reject, "malformed admin reject payment ID");

      expect(await readMutationSnapshot({ groupId: cohort.groupId, paymentId, memberId: member._id })).toEqual(beforeAdmin);

      await loginAs(context, {
        email: memberEmail,
        name: memberName,
        studentRecordId: memberRecordId,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      const applyCredit = await context.request.post(`/api/member/payments/${INVALID_ID}/apply-credit`, { data: {} });
      await expectNotFound(applyCredit, "malformed member apply-credit payment ID");

      expect(await readMutationSnapshot({ groupId: cohort.groupId, paymentId, memberId: member._id })).toEqual(beforeAdmin);
    } finally {
      await connectE2eDb();
      if (paymentId) await PaymentModel.deleteOne({ _id: paymentId, groupId: cohort.groupId });
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId, groupId: cohort.groupId });
      await MemberBalanceLedgerModel.deleteMany({ groupId: cohort.groupId });
      await AuditLogModel.deleteMany({ groupId: cohort.groupId });
      if (memberId) await UserModel.updateOne({ _id: memberId }, { $set: { studentRecordId: null } });
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      if (memberRecordId) await StudentRecordModel.deleteOne({ _id: memberRecordId });
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(cohort.groupId) });
    }
  });
});
