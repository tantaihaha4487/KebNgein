import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import { AuditLogModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, ensureTestCohortForStudentId, randomTestStudentId } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";
import { visibleRecord } from "./helpers/ui";

test.describe("QA: pending-user approval UI", () => {
  test("approves a pending user from the real dialog and links a Student Record", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(90_000);

    const token = randomUUID();
    const pendingEmail = `e2e-qa-pending-approval-${token}@ubu.ac.th`;
    const pendingName = "E2E QA Pending Approval";
    const adminEmail = `e2e-qa-pending-approval-admin-${token}@ubu.ac.th`;
    const studentId = randomTestStudentId();
    const studentName = `E2E QA Approved Student ${token.slice(0, 8)}`;
    const cohortCode = studentId.slice(0, 2);
    let pendingContext: BrowserContext | undefined;
    let pendingUserId: string | undefined;
    let adminUserId: string | undefined;

    try {
      await ensureTestCohortForStudentId(studentId);

      pendingContext = await browser.newContext();
      pendingUserId = await loginAs(pendingContext, {
        email: pendingEmail,
        name: pendingName,
        status: "pending",
        cohortCode,
      });
      adminUserId = await loginAs(context, {
        email: adminEmail,
        name: "E2E QA Pending Approval Admin",
        isSuperAdmin: true,
        status: "active",
        cohortCode,
      });

      await page.goto("/admin/system/pending", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "คิวผู้ใช้รอตรวจสอบ", exact: true })).toBeVisible();

      const request = visibleRecord(page, pendingEmail);
      await expect(request).toBeVisible();
      await request.getByRole("button", { name: "อนุมัติ", exact: true }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: `อนุมัติ ${pendingName}`, exact: true })).toBeVisible();
      await dialog.getByLabel("รหัสนักศึกษา").fill(studentId);
      await dialog.getByLabel("ชื่อ-นามสกุล (สำหรับข้อมูลนักศึกษา)").fill(studentName);

      await dialog.getByRole("button", { name: "ยืนยันอนุมัติ", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/system\/pending$/);
      await expect(page.getByRole("heading", { name: "คิวผู้ใช้รอตรวจสอบ", exact: true })).toBeVisible();
      await expect(visibleRecord(page, pendingEmail)).toHaveCount(0);

      const approvedUser = await UserModel.findById(pendingUserId).lean();
      expect(approvedUser?.status).toBe("active");
      expect(approvedUser?.submittedStudentId).toBe(studentId);
      expect(approvedUser?.studentRecordId).toBeTruthy();

      const linkedRecord = await StudentRecordModel.findOne({ studentId }).lean();
      expect(linkedRecord).toBeTruthy();
      expect(linkedRecord?.status).toBe("linked");
      expect(String(linkedRecord?.linkedUserId)).toBe(String(pendingUserId));
      expect(String(approvedUser?.studentRecordId)).toBe(String(linkedRecord?._id));
      expect(String(approvedUser?.groupId)).toBe(String(linkedRecord?.groupId));
      expect(linkedRecord?.fullName).toBe(studentName);
    } finally {
      await pendingContext?.close();

      await connectE2eDb();
      const pendingUser = await UserModel.findOne({ email: pendingEmail.toLowerCase(), isMockUser: true })
        .select("_id studentRecordId")
        .lean();
      const linkedRecord = await StudentRecordModel.findOne({ studentId }).select("_id").lean();
      const userIds = [pendingUserId, adminUserId, pendingUser?._id]
        .filter((id): id is string => Boolean(id));
      const entityIds = [pendingUserId, pendingUser?._id, pendingUser?.studentRecordId, linkedRecord?._id]
        .filter((id): id is string => Boolean(id));
      if (userIds.length > 0 || entityIds.length > 0) {
        await AuditLogModel.deleteMany({
          $or: [
            ...(userIds.length > 0 ? [{ actorUserId: { $in: userIds } }] : []),
            ...(entityIds.length > 0 ? [{ entityId: { $in: entityIds } }] : []),
          ],
        });
      }
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
      await StudentRecordModel.deleteMany({ studentId });
    }
  });
});
