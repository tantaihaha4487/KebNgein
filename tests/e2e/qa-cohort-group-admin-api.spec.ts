import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AuditLogModel, UserModel } from "@/lib/db/models";
import {
  connectE2eDb,
  ensureTestCohort,
  randomTestStudentId,
} from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

async function seededCohort() {
  return { cohortCode: "65", groupId: await ensureTestCohort("65") };
}

async function deleteUserAuditLogs(emails: string[]): Promise<void> {
  await connectE2eDb();
  const users = await UserModel.find({
    email: { $in: emails.map((email) => email.toLowerCase()) },
  }).select("_id").lean();
  const userIds = users.map((user) => user._id);
  if (userIds.length === 0) return;
  await AuditLogModel.deleteMany({
    $or: [
      { actorUserId: { $in: userIds } },
      { entityId: { $in: userIds } },
    ],
  });
}

test.describe("QA: cohort-scoped Group-admin API", () => {
  test("Super admin can grant and revoke Group-admin access with persisted audit records", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const actorEmail = `e2e-qa-cohort-role-actor-${token}@ubu.ac.th`;
    const targetEmail = `e2e-qa-cohort-role-target-${token}@ubu.ac.th`;
    const targetName = `E2E cohort role target ${token.slice(0, 8)}`;
    const cohort = await seededCohort();
    const targetStudentId = randomTestStudentId(cohort.cohortCode);
    const targetRecordId = await createAvailableStudentRecord({
      studentId: targetStudentId,
      fullName: targetName,
      rosterEmail: targetEmail,
    });
    await createActiveLinkedMember({
      email: targetEmail,
      name: targetName,
      studentRecordId: targetRecordId,
    });

    try {
      const actorId = await loginAs(context, {
        email: actorEmail,
        name: "E2E cohort role actor",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const target = await UserModel.findOne({ email: targetEmail }).select("_id groupId").lean();
      if (!target) throw new Error("Cohort Group-admin target fixture was not created");

      const endpoint = `/api/admin/${cohort.cohortCode}/members/${String(target._id)}/group-admin`;
      const memberPage = `/admin/${cohort.cohortCode}/members`;

      const grant = await context.request.post(endpoint, {
        form: { enabled: "true" },
        maxRedirects: 0,
      });
      expect(grant.status()).toBe(303);
      expect(new URL(grant.headers().location ?? "", "http://localhost:3000").pathname).toBe(memberPage);

      const appointed = await UserModel.findById(target._id).lean();
      expect(appointed?.isGroupAdmin).toBe(true);
      const grantAudit = await AuditLogModel.findOne({
        actorUserId: actorId,
        groupId: target.groupId,
        category: "cohort",
        action: "group_admin_appointed",
        entityType: "user",
        entityId: target._id,
      }).sort({ createdAt: -1 }).lean();
      expect(grantAudit).toBeTruthy();
      expect(grantAudit?.metadata).toMatchObject({
        email: targetEmail,
        enabled: true,
        groupId: cohort.groupId,
      });

      const revoke = await context.request.post(endpoint, {
        form: { enabled: "false" },
        maxRedirects: 0,
      });
      expect(revoke.status()).toBe(303);
      expect(new URL(revoke.headers().location ?? "", "http://localhost:3000").pathname).toBe(memberPage);

      const removed = await UserModel.findById(target._id).lean();
      expect(removed?.isGroupAdmin).toBe(false);
      const revokeAudit = await AuditLogModel.findOne({
        actorUserId: actorId,
        groupId: target.groupId,
        category: "cohort",
        action: "group_admin_removed",
        entityType: "user",
        entityId: target._id,
      }).sort({ createdAt: -1 }).lean();
      expect(revokeAudit).toBeTruthy();
      expect(revokeAudit?.metadata).toMatchObject({
        email: targetEmail,
        enabled: false,
        groupId: cohort.groupId,
      });
    } finally {
      await deleteUserAuditLogs([actorEmail, targetEmail]);
      await deleteMockUser(targetEmail);
      await deleteMockUser(actorEmail);
      await deleteStudentRecord(targetStudentId);
    }
  });

  test("rejects cohort Group-admin mutation from a non-Super admin", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const actorEmail = `e2e-qa-cohort-role-group-actor-${token}@ubu.ac.th`;
    const targetEmail = `e2e-qa-cohort-role-denied-target-${token}@ubu.ac.th`;
    const targetName = `E2E denied cohort role target ${token.slice(0, 8)}`;
    const cohort = await seededCohort();
    const targetStudentId = randomTestStudentId(cohort.cohortCode);
    const targetRecordId = await createAvailableStudentRecord({
      studentId: targetStudentId,
      fullName: targetName,
      rosterEmail: targetEmail,
    });
    await createActiveLinkedMember({
      email: targetEmail,
      name: targetName,
      studentRecordId: targetRecordId,
    });

    try {
      const actorId = await loginAs(context, {
        email: actorEmail,
        name: "E2E cohort Group-admin actor",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const target = await UserModel.findOne({ email: targetEmail }).select("_id").lean();
      if (!target) throw new Error("Denied cohort Group-admin target fixture was not created");

      const response = await context.request.post(
        `/api/admin/${cohort.cohortCode}/members/${String(target._id)}/group-admin`,
        { form: { enabled: "true" } },
      );
      expect(response.status()).toBe(403);
      expect(await response.json()).toEqual({ error: "ต้องเป็น Super admin เท่านั้น" });

      const unchanged = await UserModel.findById(target._id).lean();
      expect(unchanged?.isGroupAdmin).toBe(false);
      expect(await AuditLogModel.findOne({
        actorUserId: actorId,
        entityId: target._id,
        action: "group_admin_appointed",
      }).lean()).toBeNull();
    } finally {
      await deleteUserAuditLogs([actorEmail, targetEmail]);
      await deleteMockUser(targetEmail);
      await deleteMockUser(actorEmail);
      await deleteStudentRecord(targetStudentId);
    }
  });

  test("rejects invalid enabled values and missing cohort members without mutation", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const actorEmail = `e2e-qa-cohort-role-validation-${token}@ubu.ac.th`;
    const targetEmail = `e2e-qa-cohort-role-validation-target-${token}@ubu.ac.th`;
    const targetName = `E2E validation cohort role target ${token.slice(0, 8)}`;
    const cohort = await seededCohort();
    const targetStudentId = randomTestStudentId(cohort.cohortCode);
    const targetRecordId = await createAvailableStudentRecord({
      studentId: targetStudentId,
      fullName: targetName,
      rosterEmail: targetEmail,
    });
    await createActiveLinkedMember({
      email: targetEmail,
      name: targetName,
      studentRecordId: targetRecordId,
    });

    try {
      await loginAs(context, {
        email: actorEmail,
        name: "E2E cohort validation actor",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const target = await UserModel.findOne({ email: targetEmail }).select("_id").lean();
      if (!target) throw new Error("Validation cohort Group-admin target fixture was not created");
      const endpoint = `/api/admin/${cohort.cohortCode}/members/${String(target._id)}/group-admin`;

      const invalid = await context.request.post(endpoint, {
        form: { enabled: "maybe" },
      });
      expect(invalid.status()).toBe(400);
      expect(await invalid.json()).toEqual({ error: "สถานะ Group admin ไม่ถูกต้อง" });

      const missing = await context.request.post(
        `/api/admin/${cohort.cohortCode}/members/not-an-object-id/group-admin`,
        { form: { enabled: "true" } },
      );
      expect(missing.status()).toBe(404);
      expect(await missing.json()).toEqual({ error: "ไม่พบผู้ใช้ในรุ่นนี้" });

      const unchanged = await UserModel.findById(target._id).lean();
      expect(unchanged?.isGroupAdmin).toBe(false);
      expect(await AuditLogModel.findOne({
        entityId: target._id,
        action: { $in: ["group_admin_appointed", "group_admin_removed"] },
      }).lean()).toBeNull();
    } finally {
      await deleteUserAuditLogs([actorEmail, targetEmail]);
      await deleteMockUser(targetEmail);
      await deleteMockUser(actorEmail);
      await deleteStudentRecord(targetStudentId);
    }
  });
});
