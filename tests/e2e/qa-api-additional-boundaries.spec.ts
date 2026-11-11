import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";
import {
  AuditLogModel,
  CohortGroupModel,
  MemberBalanceLedgerModel,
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

function expectRedirectError(response: APIResponse, pathname: string, error: string): void {
  expect(response.status()).toBe(303);
  const location = response.headers().location;
  expect(location).toBeTruthy();
  const url = new URL(location!, "http://localhost:3000");
  expect(url.pathname).toBe(pathname);
  expect(url.searchParams.get("error")).toBe(error);
}

async function expectNotFound(response: APIResponse, label: string): Promise<void> {
  expect(response.status(), label).toBe(404);
  const body = (await response.json()) as { error?: unknown };
  expect(body.error, label).toEqual(expect.any(String));
}

test.describe("QA: additional cohort balance API boundaries", () => {
  test.describe.configure({ mode: "serial" });

  test("rejects a malformed adjustment target before writing balance or audit records", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-qa-api-balance-invalid-${randomUUID()}@ubu.ac.th`;
    let adminId = "";

    try {
      adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E invalid balance target admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const before = {
        audits: await AuditLogModel.countDocuments({ groupId: cohort.groupId }),
        ledgers: await MemberBalanceLedgerModel.countDocuments({ groupId: cohort.groupId }),
      };

      const response = await context.request.post(
        `/api/admin/${cohort.cohortCode}/members/${INVALID_ID}/adjust-balance`,
        {
          form: { amountBaht: "10.00", reason: "ไม่ควรมีผลกับสมาชิกที่ไม่ถูกต้อง" },
          maxRedirects: 0,
        },
      );
      expectRedirectError(
        response,
        `/admin/${cohort.cohortCode}/members/${INVALID_ID}`,
        "invalid-member",
      );

      await expect.poll(() => AuditLogModel.countDocuments({ groupId: cohort.groupId })).toBe(before.audits);
      expect(await MemberBalanceLedgerModel.countDocuments({ groupId: cohort.groupId })).toBe(before.ledgers);
    } finally {
      await connectE2eDb();
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: new mongoose.Types.ObjectId(adminId) });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(cohort.groupId) });
    }
  });

  test("denies cross-cohort balance mutations before touching the target member", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const source = await createRandomTestCohort();
    const target = await createRandomTestCohort();
    const adminEmail = `e2e-qa-api-balance-cross-admin-${randomUUID()}@ubu.ac.th`;
    const memberEmail = `e2e-qa-api-balance-cross-member-${randomUUID()}@ubu.ac.th`;
    const memberName = "E2E cross-cohort balance member";
    const studentId = randomTestStudentId(target.cohortCode);
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: memberName,
      rosterEmail: memberEmail,
    });
    let adminId = "";

    try {
      await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
      adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E cross-cohort balance admin",
        isGroupAdmin: true,
        cohortCode: source.cohortCode,
        groupId: source.groupId,
        status: "active",
      });

      await connectE2eDb();
      const member = await UserModel.findOne({ email: memberEmail.toLowerCase() }).lean();
      if (!member) throw new Error("Cross-cohort balance member fixture was not created");

      const beforeMember = await UserModel.findById(member._id)
        .select("balanceSatang pendingBalanceEntry")
        .lean();
      const before = {
        sourceAudits: await AuditLogModel.countDocuments({ groupId: source.groupId }),
        targetAudits: await AuditLogModel.countDocuments({ groupId: target.groupId }),
        targetLedgers: await MemberBalanceLedgerModel.countDocuments({ groupId: target.groupId }),
      };

      const adjust = await context.request.post(
        `/api/admin/${target.cohortCode}/members/${member._id}/adjust-balance`,
        {
          form: { amountBaht: "25.00", reason: "ไม่ควรปรับยอดข้ามรุ่น" },
          maxRedirects: 0,
        },
      );
      await expectNotFound(adjust, "cross-cohort adjustment");

      const recompute = await context.request.post(
        `/api/admin/${target.cohortCode}/members/${member._id}/recompute-balance`,
        { maxRedirects: 0 },
      );
      await expectNotFound(recompute, "cross-cohort recompute");

      expect(await UserModel.findById(member._id).select("balanceSatang pendingBalanceEntry").lean()).toMatchObject({
        balanceSatang: beforeMember?.balanceSatang,
        pendingBalanceEntry: beforeMember?.pendingBalanceEntry,
      });
      expect(await MemberBalanceLedgerModel.countDocuments({ groupId: target.groupId })).toBe(before.targetLedgers);
      expect(await AuditLogModel.countDocuments({ groupId: source.groupId })).toBe(before.sourceAudits);
      expect(await AuditLogModel.countDocuments({ groupId: target.groupId })).toBe(before.targetAudits);
    } finally {
      await connectE2eDb();
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: new mongoose.Types.ObjectId(adminId) });
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(source.groupId) });
      await CohortGroupModel.deleteOne({ _id: new mongoose.Types.ObjectId(target.groupId) });
    }
  });
});
