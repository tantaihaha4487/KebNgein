import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { AuditLogModel, StudentRecordModel } from "@/lib/db/models";
import { loginAs } from "./helpers/login";
import { deleteMockUser } from "./helpers/billing";
import { connectE2eDb, ensureTestCohortForStudentId, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteStudentRecord } from "./helpers/student-record";
import { visibleRecord } from "./helpers/ui";

registerTestCohortReservationCleanup();

async function studentRow(page: Page, studentId: string): Promise<Locator> {
  const row = visibleRecord(page, studentId);
  await expect(row).toHaveCount(1);
  await expect(row).toBeVisible();
  return row;
}

async function refreshStudent(page: Page, studentId: string): Promise<Locator> {
  await page.goto(`/admin/system/students?q=${encodeURIComponent(studentId)}`, { waitUntil: "commit" });
  await page.reload({ waitUntil: "commit" });
  return studentRow(page, studentId);
}

async function openEditDialog(page: Page, row: Locator, studentName: string): Promise<Locator> {
  const desktopEdit = row.getByRole("button", { name: "แก้ไข", exact: true });
  if (await desktopEdit.isVisible()) {
    await desktopEdit.click();
  } else {
    await row.getByRole("button", { name: `จัดการ ${studentName}`, exact: true }).click();
    await page.getByRole("menuitem", { name: "แก้ไข", exact: true }).click();
  }

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "แก้ไขข้อมูลนักศึกษา", exact: true })).toBeVisible();
  return dialog;
}

async function openStatusDialog(page: Page, row: Locator, studentName: string, action: "ปิดใช้งาน" | "เปิดใช้งาน"): Promise<Locator> {
  const desktopToggle = row.getByRole("button", { name: action, exact: true });
  if (await desktopToggle.isVisible()) {
    await desktopToggle.click();
  } else {
    await row.getByRole("button", { name: `จัดการ ${studentName}`, exact: true }).click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
  }

  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByRole("heading", { name: `${action} ${studentName}?`, exact: true })).toBeVisible();
  return dialog;
}

async function submitAndWaitForStudentPage(page: Page, submit: Locator): Promise<void> {
  const navigation = page.waitForURL(/\/admin\/system\/students(?:\?.*)?$/, { timeout: 30_000 });
  await submit.click();
  await navigation;
}

test.describe("QA: system student UI success paths", () => {
  test("creates, edits, deactivates, and reactivates a student through the rendered dialogs", async ({ page, context }) => {
    test.setTimeout(120_000);
    const adminEmail = `e2e-qa-student-ui-${randomUUID()}@ubu.ac.th`;
    const studentId = randomTestStudentId();
    const initialName = `E2E UI student ${randomUUID().slice(0, 8)}`;
    const updatedName = `E2E UI edited ${randomUUID().slice(0, 8)}`;
    const initialNickname = `ชื่อเล่น ${randomUUID().slice(0, 6)}`;
    const updatedNickname = `แก้แล้ว ${randomUUID().slice(0, 6)}`;
    const initialEmail = `e2e-student-initial-${randomUUID()}@ubu.ac.th`;
    const updatedEmail = `e2e-student-updated-${randomUUID()}@ubu.ac.th`;
    let adminUserId: string | null = null;

    try {
      await ensureTestCohortForStudentId(studentId);
      adminUserId = await loginAs(context, {
        email: adminEmail,
        name: "E2E System Student UI Admin",
        isSuperAdmin: true,
        cohortCode: studentId.slice(0, 2),
        status: "active",
      });

      await page.goto("/admin/system/students", { waitUntil: "commit" });
      await page.getByRole("button", { name: "เพิ่มนักศึกษา", exact: true }).click();
      const createDialog = page.getByRole("dialog");
      await expect(createDialog.getByRole("heading", { name: "เพิ่มรายชื่อนักศึกษา", exact: true })).toBeVisible();
      await createDialog.getByLabel("รหัสนักศึกษา").fill(studentId);
      await createDialog.getByLabel("ชื่อ-นามสกุล").fill(initialName);
      await createDialog.getByLabel("ชื่อเล่น (ไม่บังคับ)").fill(initialNickname);
      await createDialog.getByLabel("อีเมล (ไม่บังคับ)").fill(initialEmail);
      await submitAndWaitForStudentPage(page, createDialog.getByRole("button", { name: "เพิ่มนักศึกษา", exact: true }));

      let row = await refreshStudent(page, studentId);
      await expect(row).toContainText(initialName);
      await expect(row).toContainText(initialNickname);
      await expect(row).toContainText(initialEmail);
      await expect(row).toContainText("พร้อมเชื่อมบัญชี");

      const editDialog = await openEditDialog(page, row, initialName);
      await expect(editDialog.getByLabel("รหัสนักศึกษา")).toHaveValue(studentId);
      await editDialog.getByLabel("ชื่อ-นามสกุล").fill(updatedName);
      await editDialog.getByLabel("ชื่อเล่น (ไม่บังคับ)").fill(updatedNickname);
      await editDialog.getByLabel("อีเมล (ไม่บังคับ)").fill(updatedEmail);
      await submitAndWaitForStudentPage(page, editDialog.getByRole("button", { name: "บันทึกการแก้ไข", exact: true }));

      row = await refreshStudent(page, studentId);
      await expect(row).toContainText(updatedName);
      await expect(row).toContainText(updatedNickname);
      await expect(row).toContainText(updatedEmail);
      await expect(row).not.toContainText(initialName);

      const deactivateDialog = await openStatusDialog(page, row, updatedName, "ปิดใช้งาน");
      await expect(deactivateDialog).toContainText("นักศึกษาจะไม่อยู่ในรายการเก็บเงินที่สร้างหลังจากนี้");
      await submitAndWaitForStudentPage(page, deactivateDialog.getByRole("button", { name: "ยืนยัน", exact: true }));

      row = await refreshStudent(page, studentId);
      await expect(row).toContainText(updatedName);
      await expect(row).toContainText("ปิดใช้งาน");
      const disabledDesktopToggle = row.getByRole("button", { name: "เปิดใช้งาน", exact: true });
      if (await disabledDesktopToggle.isVisible()) {
        await expect(disabledDesktopToggle).toBeVisible();
      } else {
        await row.getByRole("button", { name: `จัดการ ${updatedName}`, exact: true }).click();
        await expect(page.getByRole("menuitem", { name: "เปิดใช้งาน", exact: true })).toBeVisible();
        await page.keyboard.press("Escape");
      }

      const reactivateDialog = await openStatusDialog(page, row, updatedName, "เปิดใช้งาน");
      await expect(reactivateDialog).toContainText("ข้อมูลนักศึกษาจะกลับมาใช้งานได้ตามปกติ");
      await submitAndWaitForStudentPage(page, reactivateDialog.getByRole("button", { name: "ยืนยัน", exact: true }));

      row = await refreshStudent(page, studentId);
      await expect(row).toContainText(updatedName);
      await expect(row).toContainText(updatedNickname);
      await expect(row).toContainText(updatedEmail);
      await expect(row).toContainText("พร้อมเชื่อมบัญชี");
    } finally {
      await connectE2eDb();
      const studentRecord = await StudentRecordModel.findOne({ studentId }).select("_id").lean();
      if (adminUserId && studentRecord) {
        await AuditLogModel.deleteMany({
          actorUserId: adminUserId,
          category: "student_record",
          entityType: "StudentRecord",
          entityId: studentRecord._id,
        });
      }
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });
});
