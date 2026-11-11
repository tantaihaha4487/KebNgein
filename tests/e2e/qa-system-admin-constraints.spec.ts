import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { expect, test, type BrowserContext } from "@playwright/test";
import type { SuperAdminSource, UserStatus } from "@/lib/constants";
import { AuditLogModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

async function clearUserAuditLogs(emails: string[]): Promise<void> {
  await connectE2eDb();
  const users = await UserModel.find({ email: { $in: emails.map((email) => email.toLowerCase()) } }).select("_id").lean();
  const ids = users.map((user) => user._id);
  if (ids.length === 0) return;
  await AuditLogModel.deleteMany({
    $or: [{ actorUserId: { $in: ids } }, { entityId: { $in: ids } }],
  });
}

type SuperAdminSnapshot = {
  _id: Types.ObjectId;
  status: UserStatus;
  isSuperAdmin: boolean;
  superAdminSource: SuperAdminSource | null;
};

/**
 * This case needs exactly its two temporary UI-appointed accounts to exercise
 * the last-active-admin guard. Other specs intentionally leave mock admins in
 * the shared E2E database, so suspend those rows for the duration of the case
 * and restore their complete role/status state during cleanup.
 */
async function suspendUnrelatedActiveSuperAdmins(): Promise<SuperAdminSnapshot[]> {
  await connectE2eDb();
  const rows = await UserModel.find({
    status: "active",
    isSuperAdmin: true,
    superAdminSource: { $in: ["env", "ui"] },
  }).select("_id status isSuperAdmin superAdminSource").lean();
  const snapshots = rows.map((row) => ({
    _id: row._id,
    status: row.status ?? "active",
    isSuperAdmin: Boolean(row.isSuperAdmin),
    superAdminSource: row.superAdminSource ?? null,
  }));
  if (snapshots.length > 0) {
    await UserModel.updateMany(
      { _id: { $in: snapshots.map((snapshot) => snapshot._id) } },
      { $set: { status: "disabled" } },
    );
  }
  return snapshots;
}

async function restoreSuperAdminSnapshots(snapshots: SuperAdminSnapshot[]): Promise<void> {
  if (snapshots.length === 0) return;
  await Promise.all(snapshots.map((snapshot) => UserModel.updateOne(
    { _id: snapshot._id },
    {
      $set: {
        status: snapshot.status,
        isSuperAdmin: snapshot.isSuperAdmin,
        superAdminSource: snapshot.superAdminSource,
      },
    },
  )));
}

test.describe("QA: system-admin safety constraints", () => {
  test.describe.configure({ mode: "serial" });

  test("concurrent Super-admin demotions always leave an active Super admin", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    test.setTimeout(90_000);

    const token = randomUUID();
    const actorEmail = `e2e-qa-last-super-actor-${token}@ubu.ac.th`;
    const targetEmail = `e2e-qa-last-super-target-${token}@ubu.ac.th`;
    let actorId: string | null = null;
    let targetId: string | null = null;
    let targetContext: BrowserContext | null = null;
    let suspendedSuperAdmins: SuperAdminSnapshot[] = [];

    try {
      suspendedSuperAdmins = await suspendUnrelatedActiveSuperAdmins();
      actorId = await loginAs(context, {
        email: actorEmail,
        name: "E2E Last Super Actor",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });
      targetContext = await context.browser()!.newContext({ baseURL: process.env.APP_URL });
      targetId = await loginAs(targetContext, {
        email: targetEmail,
        name: "E2E Last Super Target",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });

      await connectE2eDb();
      expect(await UserModel.countDocuments({
        status: "active",
        isSuperAdmin: true,
        superAdminSource: { $in: ["env", "ui"] },
      })).toBe(2);

      const [actorResponse, targetResponse] = await Promise.all([
        context.request.delete(`/api/admin/system/admins/super/${targetId}`),
        targetContext.request.delete(`/api/admin/system/admins/super/${actorId}`),
      ]);
      const statuses = [actorResponse.status(), targetResponse.status()];
      expect(statuses.every((status) => [200, 403, 409].includes(status))).toBe(true);
      expect(statuses.filter((status) => status === 200).length).toBeLessThanOrEqual(1);
      expect(statuses.some((status) => status === 403 || status === 409)).toBe(true);

      const activeSuperAdmins = await UserModel.find({
        status: "active",
        isSuperAdmin: true,
        superAdminSource: { $in: ["env", "ui"] },
      }).select("email").lean();
      expect(activeSuperAdmins.length).toBeGreaterThanOrEqual(1);
      expect(activeSuperAdmins.some((admin) => admin.email === actorEmail || admin.email === targetEmail)).toBe(true);
      const ids = [actorId, targetId]
        .filter((value): value is string => Boolean(value))
        .map((value) => new Types.ObjectId(value));
      const demotionAudits = await AuditLogModel.countDocuments({
        action: "super_admin_demoted",
        entityId: { $in: ids },
      });
      expect(demotionAudits).toBeLessThanOrEqual(1);
      expect(demotionAudits).toBe(statuses.filter((status) => status === 200).length);
    } finally {
      if (targetContext) await targetContext.close();
      await clearUserAuditLogs([actorEmail, targetEmail]);
      await deleteMockUser(actorEmail);
      await deleteMockUser(targetEmail);
      await restoreSuperAdminSnapshots(suspendedSuperAdmins);
    }
  });

  test("rejects demotion of an environment-managed Super admin and preserves its role", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const token = randomUUID();
    const actorEmail = `e2e-qa-env-super-actor-${token}@ubu.ac.th`;
    const targetEmail = `e2e-qa-env-super-target-${token}@ubu.ac.th`;

    try {
      await connectE2eDb();
      const target = await UserModel.create({
        googleId: `mock-${targetEmail}`,
        email: targetEmail,
        name: "E2E Environment Super target",
        emailVerified: true,
        status: "active",
        isSuperAdmin: true,
        superAdminSource: "env",
        isGroupAdmin: false,
        isMockUser: true,
      });
      await loginAs(context, {
        email: actorEmail,
        name: "E2E Environment Super actor",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });

      const response = await context.request.delete(`/api/admin/system/admins/super/${target._id}`);
      expect(response.status()).toBe(409);
      expect(await response.json()).toEqual({ error: "Super admin จาก ADMIN_EMAILS ต้องนำอีเมลออกจากตัวแปรสภาพแวดล้อม" });

      const persisted = await UserModel.findById(target._id).lean();
      expect(persisted?.isSuperAdmin).toBe(true);
      expect(persisted?.superAdminSource).toBe("env");
      expect(await AuditLogModel.findOne({ action: "super_admin_demoted", entityId: target._id }).lean()).toBeNull();
    } finally {
      await clearUserAuditLogs([actorEmail, targetEmail]);
      await deleteMockUser(targetEmail);
      await deleteMockUser(actorEmail);
    }
  });

  test("rejects Group-admin appointment for an unlinked or disabled student", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");
    const token = randomUUID();
    const cohort = await createRandomTestCohort();
    const unlinkedEmail = `e2e-qa-group-constraint-unlinked-${token}@ubu.ac.th`;
    const disabledEmail = `e2e-qa-group-constraint-disabled-${token}@ubu.ac.th`;
    const adminEmail = `e2e-qa-group-constraint-admin-${token}@ubu.ac.th`;
    const disabledStudentId = randomTestStudentId(cohort.cohortCode);
    const disabledRecordId = await createAvailableStudentRecord({
      studentId: disabledStudentId,
      fullName: "E2E Disabled Group-admin candidate",
      rosterEmail: disabledEmail,
    });
    await createActiveLinkedMember({
      email: disabledEmail,
      name: "E2E Disabled Group-admin candidate",
      studentRecordId: disabledRecordId,
    });

    try {
      await connectE2eDb();
      await StudentRecordModel.updateOne({ _id: disabledRecordId }, { $set: { status: "disabled" } });
      const unlinked = await UserModel.create({
        googleId: `mock-${unlinkedEmail}`,
        email: unlinkedEmail,
        name: "E2E Unlinked Group-admin candidate",
        emailVerified: true,
        status: "active",
        isSuperAdmin: false,
        superAdminSource: null,
        isGroupAdmin: false,
        groupId: new Types.ObjectId(cohort.groupId),
        studentRecordId: null,
        isMockUser: true,
      });
      const disabled = await UserModel.findOne({ email: disabledEmail }).select("_id").lean();
      if (!disabled) throw new Error("Disabled Group-admin fixture user was not created");

      await loginAs(context, {
        email: adminEmail,
        name: "E2E Group constraint admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      const list = await context.request.get(`/api/admin/system/admins/groups?groupId=${cohort.groupId}`);
      expect(list.ok()).toBe(true);
      const members = (await list.json()) as { members: Array<{ id: string; email: string }> };
      expect(members.members.some((member) => member.email === unlinkedEmail)).toBe(false);
      expect(members.members.some((member) => member.email === disabledEmail)).toBe(false);

      const unlinkedResponse = await context.request.post("/api/admin/system/admins/groups", {
        data: { userId: String(unlinked._id), enabled: true },
      });
      expect(unlinkedResponse.status()).toBe(409);
      expect(await unlinkedResponse.json()).toEqual({ error: "Group admin ต้องเป็นสมาชิกที่ใช้งานอยู่และสังกัดรุ่น" });

      const disabledResponse = await context.request.post("/api/admin/system/admins/groups", {
        data: { userId: String(disabled._id), enabled: true },
      });
      expect(disabledResponse.status()).toBe(409);
      expect(await disabledResponse.json()).toEqual({ error: "Group admin ต้องมีระเบียนนักศึกษาที่เชื่อมกับรุ่นเดียวกัน" });

      expect((await UserModel.findById(unlinked._id).lean())?.isGroupAdmin).toBe(false);
      expect((await UserModel.findById(disabled._id).lean())?.isGroupAdmin).toBe(false);
      expect(await AuditLogModel.find({ entityId: { $in: [unlinked._id, disabled._id] }, action: "group_admin_appointed" }).lean()).toHaveLength(0);
    } finally {
      await clearUserAuditLogs([unlinkedEmail, disabledEmail, adminEmail]);
      await deleteMockUser(unlinkedEmail);
      await deleteMockUser(disabledEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(disabledStudentId);
    }
  });
});
