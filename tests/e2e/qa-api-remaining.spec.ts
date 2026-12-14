import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { expect, test } from "@playwright/test";
import {
  AppSettingsModel,
  APP_SETTINGS_ID,
  AuditLogModel,
  CollectionBatchModel,
  CollectionModel,
  UserModel,
} from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import {
  createActiveLinkedMember,
  deleteBatchByTitle,
  deleteMockUser,
} from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("QA: remaining system API routes", () => {
  // These direct API checks include a singleton read and state-changing role calls.
  // Run them once to keep the two Playwright projects from duplicating the fixtures.
  test.describe.configure({ mode: "serial" });

  test("super admin can read a batch with its cohort and collection details", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const adminEmail = `e2e-qa-api-batches-${token}@ubu.ac.th`;
    const adminName = `E2E API Batch Admin ${token.slice(0, 8)}`;
    const title = `E2E API batch ${token}`;
    const cohort = await createRandomTestCohort();
    const dueDate = new Date("2030-01-15T00:00:00.000Z");

    try {
      const adminId = await loginAs(context, {
        email: adminEmail,
        name: adminName,
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });

      await connectE2eDb();
      const batch = await CollectionBatchModel.create({
        title,
        reason: "ตรวจสอบ API รายการเก็บเงินข้ามรุ่น",
        amountPerMemberSatang: 12550,
        dueDate,
        groupIds: [cohort.groupId],
        createdBy: adminId,
      });
      const collection = await CollectionModel.create({
        groupId: cohort.groupId,
        type: "urgent",
        batchId: batch._id,
        title,
        reason: "ตรวจสอบ API รายการเก็บเงินข้ามรุ่น",
        amountPerMemberSatang: 12550,
        dueDate,
        status: "active",
        createdBy: adminId,
      });

      const response = await context.request.get("/api/admin/system/batches");
      expect(response.ok()).toBe(true);
      const body = (await response.json()) as {
        batches: Array<{
          batchId: string;
          title: string;
          reason: string;
          amountPerMemberSatang: number;
          dueDate: string;
          createdBy: string;
          cohorts: Array<{
            groupId: string;
            cohortCode: string;
            nickname: string | null;
            status: string;
            collectionId: string | null;
          }>;
        }>;
      };
      const result = body.batches.find((entry) => entry.batchId === String(batch._id));
      expect(result).toMatchObject({
        batchId: String(batch._id),
        title,
        reason: "ตรวจสอบ API รายการเก็บเงินข้ามรุ่น",
        amountPerMemberSatang: 12550,
        dueDate: dueDate.toISOString(),
        createdBy: adminName,
        cohorts: [
          {
            groupId: cohort.groupId,
            cohortCode: cohort.cohortCode,
            status: "active",
            collectionId: String(collection._id),
          },
        ],
      });
    } finally {
      await deleteBatchByTitle(title);
      await deleteMockUser(adminEmail);
    }
  });

  test("super admin can read the system settings payload", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const adminEmail = `e2e-qa-api-settings-${randomUUID()}@ubu.ac.th`;
    try {
      await connectE2eDb();
      const before = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
      await loginAs(context, {
        email: adminEmail,
        name: "E2E API Settings Admin",
        isSuperAdmin: true,
        status: "active",
      });

      const response = await context.request.get("/api/admin/system/settings");
      expect(response.ok()).toBe(true);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({
        emailSendingEnabled: before?.emailSendingEnabled ?? false,
        studentReviewEmailsEnabled: before?.studentReviewEmailsEnabled === true,
        ocrEnabled: before?.ocrEnabled ?? true,
        automaticCyclesEnabled: before?.automaticCyclesEnabled ?? true,
        billRetroactivelyOnMemberLink: before?.billRetroactivelyOnMemberLink === true,
        appDisplayName: before?.appDisplayName ?? "KebNgein",
        supportContact: before?.supportContact ?? "",
      });
    } finally {
      await deleteMockUser(adminEmail);
    }
  });

  test("super admin can grant and revoke a Group-admin role through the role API", async ({ context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    const token = randomUUID();
    const actorEmail = `e2e-qa-api-role-actor-${token}@ubu.ac.th`;
    const targetEmail = `e2e-qa-api-role-target-${token}@ubu.ac.th`;
    const targetName = `E2E API Role Target ${token.slice(0, 8)}`;
    const cohort = await createRandomTestCohort();
    const targetStudentId = randomTestStudentId(cohort.cohortCode);
    const recordId = await createAvailableStudentRecord({
      studentId: targetStudentId,
      fullName: targetName,
      rosterEmail: targetEmail,
    });
    await createActiveLinkedMember({ email: targetEmail, name: targetName, studentRecordId: recordId });

    let targetId: string | null = null;
    let targetObjectId: Types.ObjectId | null = null;
    let actorId: string | null = null;
    try {
      actorId = await loginAs(context, {
        email: actorEmail,
        name: "E2E API Role Actor",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await connectE2eDb();
      const target = await UserModel.findOne({ email: targetEmail }).select("_id").lean();
      if (!target) throw new Error("Role API target fixture was not created");
      targetId = String(target._id);
      targetObjectId = target._id;

      const memberPath = `/admin/${cohort.cohortCode}/members`;
      const grant = await context.request.post(`/api/admin/system/users/${targetId}/role`, {
        form: { role: "admin" },
        maxRedirects: 0,
      });
      expect(grant.status()).toBe(303);
      expect(new URL(grant.headers().location ?? "", "http://localhost:3000").pathname).toBe(memberPath);

      const appointed = await UserModel.findById(targetId).lean();
      expect(appointed?.isGroupAdmin).toBe(true);
      const grantAudit = await AuditLogModel.findOne({
        actorUserId: actorId,
        entityId: targetObjectId,
        action: "group_admin_granted",
      }).lean();
      expect(grantAudit?.category).toBe("admin");

      const revoke = await context.request.post(`/api/admin/system/users/${targetId}/role`, {
        form: { role: "member" },
        maxRedirects: 0,
      });
      expect(revoke.status()).toBe(303);
      expect(new URL(revoke.headers().location ?? "", "http://localhost:3000").pathname).toBe(memberPath);

      const removed = await UserModel.findById(targetId).lean();
      expect(removed?.isGroupAdmin).toBe(false);
      const revokeAudit = await AuditLogModel.findOne({
        actorUserId: actorId,
        entityId: targetObjectId,
        action: "group_admin_revoked",
      }).lean();
      expect(revokeAudit?.category).toBe("admin");
    } finally {
      await connectE2eDb();
      const auditFilter = {
        $or: [
          ...(actorId ? [{ actorUserId: actorId }] : []),
          ...(targetObjectId ? [{ entityId: targetObjectId }] : []),
        ],
      };
      if (auditFilter.$or.length) await AuditLogModel.deleteMany(auditFilter);
      await deleteMockUser(targetEmail);
      await deleteMockUser(actorEmail);
      await deleteStudentRecord(targetStudentId);
    }
  });

  test("cron notification processing rejects missing and incorrect bearer auth", async ({ request }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "direct API coverage runs once");

    for (const headers of [{}, { Authorization: `Bearer wrong-${randomUUID()}` }]) {
      const response = await request.get("/api/cron/process-notifications", { headers });
      expect(response.status()).toBe(401);
      expect(await response.json()).toEqual({ error: "Unauthorized" });
    }
  });
});
