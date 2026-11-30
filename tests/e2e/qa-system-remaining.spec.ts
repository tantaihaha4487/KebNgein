import { randomInt, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { AuditLogModel, CohortGroupModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";
import { visibleRecord } from "./helpers/ui";

registerTestCohortReservationCleanup();

async function findUnusedCohortCode(): Promise<string> {
  await connectE2eDb();
  const candidates = Array.from({ length: 100 }, (_, index) => String(index).padStart(2, "0"));
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(0, index + 1);
    [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
  }
  const existing = new Set(await CohortGroupModel.distinct("cohortCode", { cohortCode: { $in: candidates } }));
  const available = candidates.find((code) => !existing.has(code));
  if (!available) throw new Error("No unused cohort code is available for the CSV validation test");
  return available;
}

async function clearUserAuditLogs(emails: string[]): Promise<void> {
  await connectE2eDb();
  const users = await UserModel.find({ email: { $in: emails.map((email) => email.toLowerCase()) } }).select("_id").lean();
  if (users.length > 0) await AuditLogModel.deleteMany({ entityId: { $in: users.map((user) => user._id) } });
}

async function clearStudentAuditLogs(studentId: string): Promise<void> {
  await connectE2eDb();
  const record = await StudentRecordModel.findOne({ studentId }).select("_id").lean();
  if (record) await AuditLogModel.deleteMany({ entityId: record._id });
}

async function openMoveDialog(page: Page, studentId: string, studentName: string) {
  const row = visibleRecord(page, studentId);
  await expect(row).toBeVisible();

  const desktopTrigger = row.getByRole("button", { name: "ย้ายรุ่น", exact: true });
  if (await desktopTrigger.isVisible()) {
    await desktopTrigger.click();
  } else {
    await row.getByRole("button", { name: `จัดการ ${studentName}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "ย้ายรุ่น", exact: true }).click();
  }

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: `ย้าย ${studentName} ไปอีกรุ่น`, exact: true })).toBeVisible();
  return dialog;
}

async function completeMove(page: Page, studentId: string, studentName: string, recordId: string, targetGroupId: string): Promise<void> {
  const dialog = await openMoveDialog(page, studentId, studentName);
  await dialog.getByLabel("รุ่นปลายทาง").selectOption(targetGroupId);

  const previewResponse = page.waitForResponse((response) =>
    response.url().includes(`/api/admin/system/students/${recordId}/move`) && response.request().method() === "GET",
  );
  await dialog.getByRole("button", { name: "ตรวจสอบเงื่อนไข", exact: true }).click();
  expect((await previewResponse).ok()).toBe(true);
  await expect(dialog).toContainText("ย้ายได้");

  await dialog.getByRole("button", { name: "ยืนยันการย้าย", exact: true }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation.getByRole("heading", { name: `ยืนยันย้าย ${studentName}?`, exact: true })).toBeVisible();
  const moveResponse = page.waitForResponse((response) =>
    response.url().endsWith(`/api/admin/system/students/${recordId}/move`) && response.request().method() === "POST",
  );
  await confirmation.getByRole("button", { name: "ยืนยันย้ายรุ่น", exact: true }).click();
  expect((await moveResponse).ok()).toBe(true);
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "ย้ายรุ่นนักศึกษาแล้ว" }).last()).toBeVisible();
}

test.describe("QA: remaining system-admin and student controls", () => {
  test("demotes a UI-appointed Super admin while blocking self and environment-sourced demotion", async ({ page, context }) => {
    test.setTimeout(90_000);
    const token = randomUUID();
    const actorEmail = `e2e-qa-demotion-actor-${token}@ubu.ac.th`;
    const uiTargetEmail = `e2e-qa-demotion-ui-${token}@ubu.ac.th`;
    const envTargetEmail = `e2e-qa-demotion-env-${token}@ubu.ac.th`;
    const uiTargetName = "E2E UI-appointed demotion target";

    try {
      await connectE2eDb();
      const uiTarget = await UserModel.create({
        googleId: `mock-${uiTargetEmail}`,
        email: uiTargetEmail,
        name: uiTargetName,
        emailVerified: true,
        status: "active",
        isSuperAdmin: true,
        superAdminSource: "ui",
        isGroupAdmin: false,
        isMockUser: true,
      });
      await UserModel.create({
        googleId: `mock-${envTargetEmail}`,
        email: envTargetEmail,
        name: "E2E Environment demotion target",
        emailVerified: true,
        status: "active",
        isSuperAdmin: true,
        superAdminSource: "env",
        isGroupAdmin: false,
        isMockUser: true,
      });

      const actor = await loginAs(context, {
        email: actorEmail,
        name: "E2E Demotion Actor",
        isSuperAdmin: true,
        status: "active",
      });

      await page.goto("/admin/system/admins", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "จัดการผู้ดูแล", exact: true })).toBeVisible();

      const selfRow = visibleRecord(page, actorEmail);
      const envRow = visibleRecord(page, envTargetEmail);
      const uiRow = visibleRecord(page, uiTargetEmail);
      await expect(selfRow.getByRole("button", { name: "ลดสิทธิ์", exact: true })).toBeDisabled();
      await expect(selfRow).toContainText("ไม่สามารถลดสิทธิ์บัญชีที่กำลังใช้งานได้");
      await expect(envRow.getByRole("button", { name: "ลดสิทธิ์", exact: true })).toBeDisabled();
      await expect(envRow).toContainText("ต้องนำอีเมลออกจาก ADMIN_EMAILS ก่อน");
      await expect(uiRow.getByRole("button", { name: "ลดสิทธิ์", exact: true })).toBeEnabled();

      await uiRow.getByRole("button", { name: "ลดสิทธิ์", exact: true }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation.getByRole("heading", { name: `ลดสิทธิ์ ${uiTargetName}?`, exact: true })).toBeVisible();
      const response = page.waitForResponse((request) =>
        request.url().endsWith(`/api/admin/system/admins/super/${uiTarget._id}`) && request.request().method() === "DELETE",
      );
      await confirmation.getByRole("button", { name: "ลดสิทธิ์ซูเปอร์แอดมิน", exact: true }).click();
      expect((await response).ok()).toBe(true);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "ลดสิทธิ์ซูเปอร์แอดมินแล้ว" }).last()).toBeVisible();
      await expect(confirmation).toBeHidden();
      await expect(visibleRecord(page, uiTargetEmail)).toHaveCount(0);

      const demoted = await UserModel.findById(uiTarget._id).lean();
      expect(demoted?.isSuperAdmin).toBe(false);
      expect(demoted?.superAdminSource).toBeNull();
      expect((await UserModel.findOne({ email: actorEmail }).lean())?.isSuperAdmin).toBe(true);
      expect((await UserModel.findOne({ email: envTargetEmail }).lean())?.isSuperAdmin).toBe(true);
      const audit = await AuditLogModel.findOne({
        actorUserId: actor,
        action: "super_admin_demoted",
        entityId: uiTarget._id,
      }).lean();
      expect(audit?.metadata).toMatchObject({ email: uiTargetEmail, source: "ui" });
    } finally {
      await clearUserAuditLogs([actorEmail, uiTargetEmail, envTargetEmail]);
      await deleteMockUser(uiTargetEmail);
      await deleteMockUser(envTargetEmail);
      await deleteMockUser(actorEmail);
    }
  });

  test("appoints and removes a Group admin only for an active linked member", async ({ page, context }) => {
    test.setTimeout(90_000);
    const token = randomUUID();
    const cohort = await createRandomTestCohort();
    const activeStudentId = randomTestStudentId(cohort.cohortCode);
    const disabledStudentId = randomTestStudentId(cohort.cohortCode);
    const activeEmail = `e2e-qa-group-role-active-${token}@ubu.ac.th`;
    const disabledEmail = `e2e-qa-group-role-disabled-${token}@ubu.ac.th`;
    const actorEmail = `e2e-qa-group-role-actor-${token}@ubu.ac.th`;
    const activeName = "E2E Group role candidate";
    const activeRecordId = await createAvailableStudentRecord({ studentId: activeStudentId, fullName: activeName, rosterEmail: activeEmail });
    const disabledRecordId = await createAvailableStudentRecord({ studentId: disabledStudentId, fullName: "E2E Disabled Group role", rosterEmail: disabledEmail });
    await createActiveLinkedMember({ email: activeEmail, name: activeName, studentRecordId: activeRecordId });
    await createActiveLinkedMember({ email: disabledEmail, name: "E2E Disabled Group role", studentRecordId: disabledRecordId });

    try {
      await connectE2eDb();
      await StudentRecordModel.updateOne({ _id: disabledRecordId }, { $set: { status: "disabled" } });
      const actorId = await loginAs(context, {
        email: actorEmail,
        name: "E2E Group role actor",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });

      await page.goto("/admin/system/admins", { waitUntil: "commit" });
      await page.getByRole("tab", { name: /แอดมินรุ่น/ }).click();
      const cohortSelect = page.getByLabel("เลือกรุ่น");
      await expect(cohortSelect).toBeVisible();
      await cohortSelect.selectOption(cohort.groupId);

      const activeRow = visibleRecord(page, activeEmail);
      await expect(activeRow).toBeVisible();
      await expect(visibleRecord(page, disabledEmail)).toHaveCount(0);
      const roleSwitch = activeRow.getByRole("switch");
      await expect(roleSwitch).not.toBeChecked();

      const appointResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/admins/groups") && response.request().method() === "POST",
      );
      await roleSwitch.click();
      expect((await appointResponse).ok()).toBe(true);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกสิทธิ์แล้ว" }).last()).toBeVisible();
      await expect(roleSwitch).toBeChecked();

      const appointed = await UserModel.findOne({ email: activeEmail }).lean();
      expect(appointed?.isGroupAdmin).toBe(true);
      expect(appointed?.groupId).toBeTruthy();
      const appointedAudit = await AuditLogModel.findOne({ actorUserId: actorId, action: "group_admin_appointed", entityId: appointed?._id }).lean();
      expect(appointedAudit?.groupId).toEqual(appointed?.groupId);

      await roleSwitch.click();
      const removeDialog = page.getByRole("alertdialog");
      await expect(removeDialog.getByRole("heading", { name: `ถอดสิทธิ์แอดมินรุ่นของ ${activeName}?`, exact: true })).toBeVisible();
      const removeResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/admins/groups") && response.request().method() === "POST",
      );
      await removeDialog.getByRole("button", { name: "ถอดสิทธิ์แอดมินรุ่น", exact: true }).click();
      expect((await removeResponse).ok()).toBe(true);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกสิทธิ์แล้ว" }).last()).toBeVisible();
      await expect(removeDialog).toBeHidden();
      await expect(roleSwitch).not.toBeChecked();

      const removed = await UserModel.findOne({ email: activeEmail }).lean();
      expect(removed?.isGroupAdmin).toBe(false);
      const removedAudit = await AuditLogModel.findOne({ actorUserId: actorId, action: "group_admin_removed", entityId: removed?._id }).lean();
      expect(removedAudit?.groupId).toEqual(removed?.groupId);
    } finally {
      await clearUserAuditLogs([activeEmail, disabledEmail, actorEmail]);
      await deleteMockUser(activeEmail);
      await deleteMockUser(disabledEmail);
      await deleteMockUser(actorEmail);
      await deleteStudentRecord(activeStudentId);
      await deleteStudentRecord(disabledStudentId);
    }
  });

  test("shows row-level errors and imports no rows when CSV contains a student from a missing cohort", async ({ page, context }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "shared E2E DB exhausts the 00–99 cohort-code space after the desktop run",
    );
    test.setTimeout(90_000);
    const adminEmail = `e2e-qa-csv-missing-cohort-${randomUUID()}@ubu.ac.th`;
    const validCohort = await createRandomTestCohort();
    const missingCode = await findUnusedCohortCode();
    const validStudentId = randomTestStudentId(validCohort.cohortCode);
    const missingStudentId = randomTestStudentId(missingCode);
    const csv = `studentId,fullName\n${validStudentId},E2E Valid CSV row\n${missingStudentId},E2E Missing cohort row`;

    try {
      await loginAs(context, { email: adminEmail, name: "E2E CSV Missing Cohort Admin", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/students", { waitUntil: "commit" });
      await page.getByRole("button", { name: "นำเข้า CSV", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "นำเข้ารายชื่อนักศึกษาจาก CSV", exact: true })).toBeVisible();
      await dialog.locator("#csv-file").setInputFiles({
        name: "missing-cohort.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv, "utf8"),
      });
      const response = page.waitForResponse((request) =>
        request.url().endsWith("/api/admin/system/students/import") && request.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      expect((await response).status()).toBe(400);
      await expect(dialog).toContainText(`ยังไม่มีรุ่น ${missingCode}`);
      await expect(dialog.locator("tbody tr")).toHaveCount(1);

      await connectE2eDb();
      expect(await StudentRecordModel.countDocuments({ studentId: { $in: [validStudentId, missingStudentId] } })).toBe(0);
    } finally {
      await deleteStudentRecord(validStudentId);
      await deleteStudentRecord(missingStudentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("moves an unlinked student after a successful preview and records the cohort audit", async ({ page, context }) => {
    test.setTimeout(90_000);
    const token = randomUUID();
    const source = await createRandomTestCohort();
    const target = await createRandomTestCohort();
    const studentId = randomTestStudentId(source.cohortCode);
    const studentName = `E2E Move student ${token.slice(0, 8)}`;
    const adminEmail = `e2e-qa-move-unlinked-${token}@ubu.ac.th`;
    const recordId = await createAvailableStudentRecord({ studentId, fullName: studentName });

    try {
      const actorId = await loginAs(context, { email: adminEmail, name: "E2E Move Admin", isSuperAdmin: true, status: "active" });
      await page.goto(`/admin/system/students?q=${studentId}`, { waitUntil: "commit" });
      await completeMove(page, studentId, studentName, recordId, target.groupId);

      await connectE2eDb();
      const moved = await StudentRecordModel.findById(recordId).lean();
      if (!moved) throw new Error("Moved student record was not found");
      expect(String(moved?.groupId)).toBe(target.groupId);
      expect(String(moved?.cohortOverrideGroupId)).toBe(target.groupId);
      const audit = await AuditLogModel.findOne({ actorUserId: actorId, action: "student_moved", entityId: moved._id }).lean();
      expect(String(audit?.groupId)).toBe(source.groupId);
      expect(audit?.metadata).toMatchObject({ studentId, oldGroupId: source.groupId, newGroupId: target.groupId, linkedUserId: null });
    } finally {
      await clearStudentAuditLogs(studentId);
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("moving a Group admin transfers the member and removes the role", async ({ page, context }) => {
    test.setTimeout(90_000);
    const token = randomUUID();
    const source = await createRandomTestCohort();
    const target = await createRandomTestCohort();
    const studentId = randomTestStudentId(source.cohortCode);
    const studentName = `E2E Move Group admin ${token.slice(0, 8)}`;
    const memberEmail = `e2e-qa-move-group-admin-${token}@ubu.ac.th`;
    const adminEmail = `e2e-qa-move-group-actor-${token}@ubu.ac.th`;
    const recordId = await createAvailableStudentRecord({ studentId, fullName: studentName, rosterEmail: memberEmail });
    await createActiveLinkedMember({ email: memberEmail, name: studentName, studentRecordId: recordId });

    try {
      await connectE2eDb();
      await UserModel.updateOne({ email: memberEmail }, { $set: { isGroupAdmin: true } });
      const memberBefore = await UserModel.findOne({ email: memberEmail }).select("_id").lean();
      if (!memberBefore) throw new Error("Group-admin fixture user was not created");
      const actorId = await loginAs(context, { email: adminEmail, name: "E2E Move Group Actor", isSuperAdmin: true, status: "active" });

      await page.goto(`/admin/system/students?q=${studentId}`, { waitUntil: "commit" });
      await completeMove(page, studentId, studentName, recordId, target.groupId);

      const movedRecord = await StudentRecordModel.findById(recordId).lean();
      const movedUser = await UserModel.findById(memberBefore._id).lean();
      if (!movedRecord) throw new Error("Moved student record was not found");
      expect(String(movedRecord?.groupId)).toBe(target.groupId);
      expect(String(movedUser?.groupId)).toBe(target.groupId);
      expect(movedUser?.isGroupAdmin).toBe(false);
      const audit = await AuditLogModel.findOne({ actorUserId: actorId, action: "student_moved", entityId: movedRecord._id }).lean();
      expect(String(audit?.groupId)).toBe(source.groupId);
      expect(audit?.metadata).toMatchObject({ studentId, oldGroupId: source.groupId, newGroupId: target.groupId, linkedUserId: String(memberBefore._id) });
    } finally {
      await clearStudentAuditLogs(studentId);
      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("keeps the move confirmation disabled when a linked member has a non-zero balance", async ({ page, context }) => {
    test.setTimeout(90_000);
    const token = randomUUID();
    const source = await createRandomTestCohort();
    const target = await createRandomTestCohort();
    const studentId = randomTestStudentId(source.cohortCode);
    const studentName = `E2E Blocked move ${token.slice(0, 8)}`;
    const memberEmail = `e2e-qa-move-blocked-${token}@ubu.ac.th`;
    const adminEmail = `e2e-qa-move-blocked-actor-${token}@ubu.ac.th`;
    const recordId = await createAvailableStudentRecord({ studentId, fullName: studentName, rosterEmail: memberEmail });
    await createActiveLinkedMember({ email: memberEmail, name: studentName, studentRecordId: recordId });

    try {
      await connectE2eDb();
      await UserModel.updateOne({ email: memberEmail }, { $set: { balanceSatang: 100 } });
      await loginAs(context, { email: adminEmail, name: "E2E Blocked Move Admin", isSuperAdmin: true, status: "active" });
      await page.goto(`/admin/system/students?q=${studentId}`, { waitUntil: "commit" });

      const dialog = await openMoveDialog(page, studentId, studentName);
      await dialog.getByLabel("รุ่นปลายทาง").selectOption(target.groupId);
      const previewResponse = page.waitForResponse((response) =>
        response.url().includes(`/api/admin/system/students/${recordId}/move`) && response.request().method() === "GET",
      );
      await dialog.getByRole("button", { name: "ตรวจสอบเงื่อนไข", exact: true }).click();
      expect((await previewResponse).ok()).toBe(true);
      await expect(dialog).toContainText("ยังย้ายไม่ได้");
      await expect(dialog.getByRole("button", { name: "ยืนยันการย้าย", exact: true })).toBeDisabled();
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
    } finally {
      await clearStudentAuditLogs(studentId);
      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });
});
