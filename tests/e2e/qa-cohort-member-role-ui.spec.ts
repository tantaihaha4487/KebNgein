import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import { AuditLogModel } from "@/lib/db/models";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import {
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { visibleRecord } from "./helpers/ui";

registerTestCohortReservationCleanup();

test.describe("QA: cohort member role and student-record dialogs", () => {
  test("links an unlinked member from the cohort member dialog and keeps the link after reload", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(90_000);

    const token = randomUUID();
    const cohort = await createRandomTestCohort();
    const memberEmail = `e2e-cohort-link-ui-member-${token}@ubu.ac.th`;
    const adminEmail = `e2e-cohort-link-ui-admin-${token}@ubu.ac.th`;
    const memberName = `E2E cohort link UI member ${token.slice(0, 8)}`;
    const studentId = randomTestStudentId(cohort.cohortCode);
    let fixtureContext: BrowserContext | null = null;

    try {
      // Create the active, unlinked user in an isolated context so it does not replace
      // the Super-admin session used for the browser interaction below.
      fixtureContext = await browser.newContext();
      await loginAs(fixtureContext, {
        email: memberEmail,
        name: memberName,
        status: "active",
        studentRecordId: null,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
      });
      await fixtureContext.close();
      fixtureContext = null;

      const studentRecordId = await createAvailableStudentRecord({
        studentId,
        fullName: memberName,
        rosterEmail: memberEmail,
      });

      await loginAs(context, {
        email: adminEmail,
        name: "E2E cohort link UI admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/members`, { waitUntil: "commit" });

      const memberRow = visibleRecord(page, memberEmail);
      await expect(memberRow).toBeVisible();
      await expect(memberRow.getByRole("button", { name: "เชื่อมรหัสนักศึกษา", exact: true })).toBeVisible();
      await memberRow.getByRole("button", { name: "เชื่อมรหัสนักศึกษา", exact: true }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: `เชื่อมรหัสนักศึกษาให้ ${memberName}`, exact: true })).toBeVisible();
      const recordSelect = dialog.getByLabel("เลือกรหัสนักศึกษาที่ยังไม่ถูกเชื่อม");
      await expect(recordSelect.locator("option:checked")).toContainText(studentId);
      await recordSelect.selectOption(studentRecordId);
      await expect(recordSelect.locator("option:checked")).toContainText(studentId);

      await Promise.all([
        page.waitForURL(new RegExp(`/admin/${cohort.cohortCode}/members$`)),
        dialog.getByRole("button", { name: "ยืนยันการเชื่อม", exact: true }).click(),
      ]);

      const linkedRow = visibleRecord(page, memberEmail);
      await expect(linkedRow).toContainText(studentId);
      await expect(linkedRow.getByRole("button", { name: "เชื่อมรหัสนักศึกษา", exact: true })).toHaveCount(0);

      await page.reload({ waitUntil: "domcontentloaded" });
      const reloadedRow = visibleRecord(page, memberEmail);
      await expect(reloadedRow).toContainText(studentId);
      await expect(reloadedRow.getByRole("button", { name: "เชื่อมรหัสนักศึกษา", exact: true })).toHaveCount(0);
    } finally {
      await fixtureContext?.close();
      await AuditLogModel.deleteMany({ groupId: cohort.groupId });
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(studentId);
    }
  });

  test("appoints and removes a Group admin from the cohort member role dialog and persists both states", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(90_000);

    const token = randomUUID();
    const cohort = await createRandomTestCohort();
    const targetEmail = `e2e-cohort-role-ui-target-${token}@ubu.ac.th`;
    const supportEmail = `e2e-cohort-role-ui-support-${token}@ubu.ac.th`;
    const adminEmail = `e2e-cohort-role-ui-admin-${token}@ubu.ac.th`;
    const targetName = `E2E cohort role UI target ${token.slice(0, 8)}`;
    const supportName = `E2E cohort role UI support ${token.slice(0, 8)}`;
    const targetStudentId = randomTestStudentId(cohort.cohortCode);
    const supportStudentId = randomTestStudentId(cohort.cohortCode);
    let supportContext: BrowserContext | null = null;
    let targetRecordId = "";
    let supportRecordId = "";

    try {
      targetRecordId = await createAvailableStudentRecord({
        studentId: targetStudentId,
        fullName: targetName,
        rosterEmail: targetEmail,
      });
      supportRecordId = await createAvailableStudentRecord({
        studentId: supportStudentId,
        fullName: supportName,
        rosterEmail: supportEmail,
      });
      await createActiveLinkedMember({ email: targetEmail, name: targetName, studentRecordId: targetRecordId });
      await createActiveLinkedMember({ email: supportEmail, name: supportName, studentRecordId: supportRecordId });

      // Keep another Group admin in the cohort so revoking the target is a valid
      // last-admin-safe state transition.
      supportContext = await browser.newContext();
      await loginAs(supportContext, {
        email: supportEmail,
        name: supportName,
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        studentRecordId: supportRecordId,
        status: "active",
      });
      await supportContext.close();
      supportContext = null;

      await loginAs(context, {
        email: adminEmail,
        name: "E2E cohort role UI admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await page.goto(`/admin/${cohort.cohortCode}/members`, { waitUntil: "commit" });

      const targetRow = visibleRecord(page, targetEmail);
      await expect(targetRow).toBeVisible();
      await expect(targetRow.getByText("สมาชิก", { exact: true })).toBeVisible();
      await targetRow.getByRole("button", { name: "ตั้งเป็นแอดมินรุ่น", exact: true }).click();

      const appointDialog = page.getByRole("alertdialog");
      await expect(appointDialog.getByRole("heading", { name: `ตั้ง ${targetName} เป็นแอดมินรุ่น?`, exact: true })).toBeVisible();
      await appointDialog.getByRole("button", { name: "ยืนยัน", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/members$`));

      const appointedRow = visibleRecord(page, targetEmail);
      await expect(appointedRow.getByText("แอดมินรุ่น", { exact: true })).toBeVisible();
      await expect(appointedRow.getByRole("button", { name: "ถอดสิทธิ์แอดมินรุ่น", exact: true })).toBeVisible();

      await page.reload({ waitUntil: "domcontentloaded" });
      const reloadedAppointedRow = visibleRecord(page, targetEmail);
      await expect(reloadedAppointedRow.getByText("แอดมินรุ่น", { exact: true })).toBeVisible();
      await expect(reloadedAppointedRow.getByRole("button", { name: "ถอดสิทธิ์แอดมินรุ่น", exact: true })).toBeVisible();

      await reloadedAppointedRow.getByRole("button", { name: "ถอดสิทธิ์แอดมินรุ่น", exact: true }).click();
      const revokeDialog = page.getByRole("alertdialog");
      await expect(revokeDialog.getByRole("heading", { name: `ถอดสิทธิ์แอดมินรุ่นของ ${targetName}?`, exact: true })).toBeVisible();
      await revokeDialog.getByRole("button", { name: "ยืนยัน", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/members$`));

      const removedRow = visibleRecord(page, targetEmail);
      await expect(removedRow.getByText("สมาชิก", { exact: true })).toBeVisible();
      await expect(removedRow.getByRole("button", { name: "ตั้งเป็นแอดมินรุ่น", exact: true })).toBeVisible();

      await page.reload({ waitUntil: "domcontentloaded" });
      const reloadedRemovedRow = visibleRecord(page, targetEmail);
      await expect(reloadedRemovedRow.getByText("สมาชิก", { exact: true })).toBeVisible();
      await expect(reloadedRemovedRow.getByRole("button", { name: "ตั้งเป็นแอดมินรุ่น", exact: true })).toBeVisible();
    } finally {
      await supportContext?.close();
      await AuditLogModel.deleteMany({ groupId: cohort.groupId });
      await deleteMockUser(targetEmail);
      await deleteMockUser(supportEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(targetStudentId);
      await deleteStudentRecord(supportStudentId);
    }
  });
});
