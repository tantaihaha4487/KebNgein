import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { expectDialogFocusContained } from "./helpers/dialog-focus";
import { visibleRecord } from "./helpers/ui";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { connectE2eDb, createRandomTestCohort, ensureTestCohortForStudentId, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { AuditLogModel, StudentRecordModel, UserModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

function randomStudentId(): string {
  return randomTestStudentId();
}

async function loginAsAdmin(context: import("@playwright/test").BrowserContext): Promise<string> {
  const email = `e2e-students-admin-${randomUUID()}@ubu.ac.th`;
  await loginAs(context, { email, name: "E2E Students Admin", isSuperAdmin: true, status: "active" });
  return email;
}

test.describe("admin student records", () => {
  test("cohort roster search stays reachable while browsing a long phone list", async ({ page, context }) => {
    const adminEmail = `e2e-cohort-roster-admin-${randomUUID()}@ubu.ac.th`;
    const cohortCode = (await createRandomTestCohort()).cohortCode;
    const studentIds = Array.from({ length: 8 }, () => randomTestStudentId(cohortCode));
    const targetStudentId = studentIds[3];

    try {
      for (const [index, studentId] of studentIds.entries()) {
        await createAvailableStudentRecord({ studentId, fullName: `E2E Cohort Student ${index + 1}` });
      }
      await loginAs(context, { email: adminEmail, name: "E2E Cohort Roster Admin", isSuperAdmin: true, cohortCode, status: "active" });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/${cohortCode}/students`);

      const search = page.getByRole("search");
      await expect(search).toHaveCSS("position", "sticky");
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const searchBox = await search.boundingBox();
      expect(searchBox?.y).toBeGreaterThan(0);
      expect(searchBox?.y).toBeLessThan(180);

      await search.getByRole("searchbox").fill(targetStudentId);
      await search.getByRole("button", { name: "ค้นหา" }).click();
      const roster = page.getByRole("region", { name: /^รายชื่อนักศึกษา/ });
      const cards = roster.getByRole("article");
      await expect(cards.filter({ hasText: targetStudentId })).toBeVisible();
      await expect(cards).toHaveCount(1);
      await search.getByRole("link", { name: "ล้างคำค้น" }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohortCode}/students$`));
      await expect(cards).toHaveCount(8);
    } finally {
      for (const studentId of studentIds) await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("searches student register by name, student ID, and email and clears empty results", async ({ page, context }) => {
    test.setTimeout(90_000);
    const adminEmail = await loginAsAdmin(context);
    const studentId = randomStudentId();
    const rosterEmail = `e2e-search-roster-${randomUUID()}@ubu.ac.th`;
    const linkedStudentId = randomStudentId();
    const linkedEmail = `e2e-search-linked-${randomUUID()}@ubu.ac.th`;
    const linkedRecordId = await createAvailableStudentRecord({ studentId: linkedStudentId, fullName: "E2E Linked Search Student" });
    await createActiveLinkedMember({ email: linkedEmail, name: "E2E Linked Search Account", studentRecordId: linkedRecordId });
    await createAvailableStudentRecord({ studentId, fullName: "E2E Searchable Student", rosterEmail });

    try {
      await page.goto("/admin/system/students");

      async function searchFor(value: string) {
        const form = page.getByRole("search");
        await form.getByRole("searchbox").fill(value);
        await form.getByRole("button", { name: "กรองและค้นหา" }).click();
        await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(value);
      }

      await searchFor("E2E Searchable Student");
      await expect(visibleRecord(page, studentId)).toBeVisible();
      await searchFor(studentId);
      await expect(visibleRecord(page, studentId)).toBeVisible();
      await searchFor(rosterEmail);
      await expect(visibleRecord(page, studentId)).toBeVisible();
      const targetRow = visibleRecord(page, studentId);
      const manageButton = targetRow.getByRole("button", { name: "จัดการ E2E Searchable Student" });
      if (await manageButton.count()) {
        await manageButton.click();
        await expect(page.getByRole("menuitem", { name: "ปิดใช้งาน", exact: true })).toBeVisible();
        await page.getByRole("menuitem", { name: "ปิดใช้งาน", exact: true }).click();
      } else {
        const deactivateButton = targetRow.getByRole("button", { name: "ปิดใช้งาน", exact: true });
        await expect(deactivateButton).toHaveClass(/border-destructive\/40/);
        await deactivateButton.click();
      }
      await expect(page.getByRole("alertdialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await searchFor(linkedEmail);
      await expect(visibleRecord(page, linkedStudentId)).toBeVisible();
      await searchFor("E2E Linked Search Account");
      await expect(visibleRecord(page, linkedStudentId)).toBeVisible();

      await searchFor(`no-student-${randomUUID()}`);
      const roster = page.getByRole("region", { name: /^รายชื่อนักศึกษา/ });
      const emptyState = roster.locator('[data-slot="empty-state"]:visible');
      await expect(emptyState.getByText("ไม่พบรายชื่อนักศึกษาที่ตรงกับคำค้น", { exact: true })).toBeVisible();
      await emptyState.getByRole("link", { name: "ล้างตัวกรอง" }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBeNull();
      await expect(roster.getByRole("searchbox")).toHaveValue("");
      await expect(roster.locator('tbody tr:visible, [data-slot="row-card"]:visible').first()).toBeVisible();
      await searchFor(studentId);
      await expect(visibleRecord(page, studentId)).toBeVisible();
    } finally {
      await deleteStudentRecord(studentId);
      await deleteStudentRecord(linkedStudentId);
      await deleteMockUser(adminEmail);
      await deleteMockUser(linkedEmail);
    }
  });

  test("mobile system roster groups every student action under the manage menu", async ({ page, context }, testInfo) => {
    const adminEmail = await loginAsAdmin(context);
    const studentId = randomStudentId();
    const fullName = "E2E Mobile Manage Student";
    await createAvailableStudentRecord({ studentId, fullName });
    await createRandomTestCohort();

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/system/students?q=${studentId}`);
      const row = page.locator('[data-slot="row-card"]').filter({ hasText: studentId });
      await expect(row).toBeVisible();
      const manage = row.getByRole("button", { name: `จัดการ ${fullName}` });
      await expect(manage).toBeVisible();
      await expect(row.getByRole("button", { name: "แก้ไข", exact: true })).toHaveCount(0);
      await expect(row.getByRole("button", { name: "ปิดใช้งาน", exact: true })).toHaveCount(0);
      await expect(row.getByRole("button", { name: "ย้ายรุ่น", exact: true })).toHaveCount(0);

      await manage.click();
      await expect(page.getByRole("menuitem", { name: "แก้ไข", exact: true })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "ปิดใช้งาน", exact: true })).toBeVisible();
      await expect(page.getByRole("menuitem", { name: "ย้ายรุ่น", exact: true })).toBeEnabled();
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await page.screenshot({ path: testInfo.outputPath("system-students-manage-menu-390.png"), fullPage: true });
      await page.getByRole("menuitem", { name: "แก้ไข", exact: true }).click();
      const editDialog = page.getByRole("dialog");
      await expect(editDialog.getByRole("heading", { name: "แก้ไขข้อมูลนักศึกษา" })).toBeVisible();
      await expectDialogFocusContained(page, editDialog);
      await page.keyboard.press("Escape");

      await manage.click();
      await page.getByRole("menuitem", { name: "ปิดใช้งาน", exact: true }).click();
      const statusDialog = page.getByRole("alertdialog");
      await expect(statusDialog.getByRole("button", { name: "ยกเลิก" })).toBeFocused();
      await expectDialogFocusContained(page, statusDialog);
      await page.keyboard.press("Escape");

      await manage.click();
      await page.getByRole("menuitem", { name: "ย้ายรุ่น", exact: true }).click();
      const moveDialog = page.getByRole("dialog");
      await expect(moveDialog.getByRole("heading", { name: `ย้าย ${fullName} ไปอีกรุ่น` })).toBeVisible();
      await expectDialogFocusContained(page, moveDialog);
      await page.keyboard.press("Escape");

      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.reload();
      const desktopRow = page.getByRole("row").filter({ hasText: studentId });
      await expect(desktopRow.getByRole("button", { name: "แก้ไข", exact: true })).toBeVisible();
      await expect(desktopRow.getByRole("button", { name: "ปิดใช้งาน", exact: true })).toBeVisible();
      await expect(desktopRow.getByRole("button", { name: "ย้ายรุ่น", exact: true })).toBeVisible();
    } finally {
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("super admin can add a student through the system endpoint", async ({ page, context }) => {
    const adminEmail = await loginAsAdmin(context);
    const studentId = randomStudentId();
    await ensureTestCohortForStudentId(studentId);

    try {
      const response = await page.request.post("/api/admin/system/students", {
        form: { studentId, fullName: "E2E Manual Add" },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(303);
      expect(response.headers().location).toMatch(/\/admin\/system\/students$/);

      await connectE2eDb();
      const record = await StudentRecordModel.findOne({ studentId }).lean();
      expect(record?.fullName).toBe("E2E Manual Add");
      expect(record?.groupId).toBeTruthy();
    } finally {
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("super admin can edit an unlinked student's details through the system endpoint", async ({ page, context }) => {
    const adminEmail = await loginAsAdmin(context);
    const studentId = randomStudentId();
    const newStudentId = randomStudentId();
    const recordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Original Name" });
    await ensureTestCohortForStudentId(newStudentId);

    try {
      const response = await page.request.post(`/api/admin/system/students/${recordId}`, {
        form: { studentId: newStudentId, fullName: "E2E Updated Name" },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(303);
      expect(response.headers().location).toMatch(/\/admin\/system\/students$/);

      await connectE2eDb();
      const record = await StudentRecordModel.findById(recordId).lean();
      expect(record?.studentId).toBe(newStudentId);
      expect(record?.fullName).toBe("E2E Updated Name");
    } finally {
      await deleteStudentRecord(studentId);
      await deleteStudentRecord(newStudentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("super admin can deactivate and reactivate a student through the system endpoint", async ({ page, context }) => {
    const adminEmail = await loginAsAdmin(context);
    const studentId = randomStudentId();
    const recordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Toggle Student" });

    try {
      const disabled = await page.request.post(`/api/admin/system/students/${recordId}/toggle-status`, {
        maxRedirects: 0,
      });
      expect(disabled.status()).toBe(303);
      await connectE2eDb();
      expect((await StudentRecordModel.findById(recordId).lean())?.status).toBe("disabled");

      const reactivated = await page.request.post(`/api/admin/system/students/${recordId}/toggle-status`, {
        maxRedirects: 0,
      });
      expect(reactivated.status()).toBe(303);
      expect((await StudentRecordModel.findById(recordId).lean())?.status).toBe("available");
    } finally {
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("CSV import validates then creates all cohort-assigned rows", async ({ page, context }) => {
    const adminEmail = await loginAsAdmin(context);
    const id1 = randomStudentId();
    const id2 = randomStudentId();
    await Promise.all([ensureTestCohortForStudentId(id1), ensureTestCohortForStudentId(id2)]);
    const csv = `studentId,fullName\n${id1},E2E CSV One\n${id2},E2E CSV Two`;

    try {
      const response = await page.request.post("/api/admin/system/students/import", {
        multipart: {
          file: {
            name: "students.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(csv, "utf-8"),
          },
        },
      });
      expect(response.status()).toBe(200);
      expect(await response.json()).toMatchObject({ ok: true, count: 2 });

      await connectE2eDb();
      const records = await StudentRecordModel.find({ studentId: { $in: [id1, id2] } }).lean();
      expect(records.map((record) => record.fullName).sort()).toEqual(["E2E CSV One", "E2E CSV Two"]);
    } finally {
      await deleteStudentRecord(id1);
      await deleteStudentRecord(id2);
      await deleteMockUser(adminEmail);
    }
  });

  test("CSV import rejects the whole file when a row already exists", async ({ page, context }) => {
    const adminEmail = await loginAsAdmin(context);
    const existingId = randomStudentId();
    const newId = randomStudentId();
    await createAvailableStudentRecord({ studentId: existingId, fullName: "E2E Existing" });
    await ensureTestCohortForStudentId(newId);
    const csv = `studentId,fullName\n${existingId},E2E Existing Dup\n${newId},E2E Should Not Import`;

    try {
      const response = await page.request.post("/api/admin/system/students/import", {
        multipart: {
          file: {
            name: "students.csv",
            mimeType: "text/csv",
            buffer: Buffer.from(csv, "utf-8"),
          },
        },
      });
      expect(response.status()).toBe(400);
      expect(await response.json()).toMatchObject({ errors: [{ message: expect.stringContaining(existingId) }] });

      await connectE2eDb();
      expect(await StudentRecordModel.findOne({ studentId: newId }).lean()).toBeNull();
      const actor = await UserModel.findOne({ email: adminEmail }).select("_id").lean();
      expect(actor).not.toBeNull();
      const audits = await AuditLogModel.find({ actorEmail: adminEmail, action: "students_import_failed" }).lean();
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        actorUserId: actor?._id,
        groupId: null,
        category: "import_export",
        entityType: "StudentRecord",
      });
      expect(audits[0].metadata).toEqual({ stage: "duplicate_student", errorCount: 1 });
      const missing = await page.request.post("/api/admin/system/students/import", { form: { file: "not-a-file" } });
      expect(missing.status()).toBe(400);
      const failedRead = await AuditLogModel.findOne({ actorEmail: adminEmail, action: "students_import_failed", "metadata.stage": "read_file" }).lean();
      expect(failedRead?.metadata).toEqual({ stage: "read_file" });
    } finally {
      await AuditLogModel.deleteMany({ actorEmail: adminEmail, action: "students_import_failed" });
      await deleteStudentRecord(existingId);
      await deleteStudentRecord(newId);
      await deleteMockUser(adminEmail);
    }
  });

  test("cohort student list stays read-only while system mutations require super admin", async ({ page, context }) => {
    const adminEmail = await loginAsAdmin(context);
    const studentId = randomStudentId();
    await createAvailableStudentRecord({ studentId, fullName: "E2E Read Only Student" });

    try {
      await page.goto(`/admin/${studentId.slice(0, 2)}/students`);
      const row = visibleRecord(page, studentId);
      await expect(row).toContainText("E2E Read Only Student");
      await expect(page.getByRole("search").getByRole("button", { name: "ค้นหา" })).toBeVisible();
      await expect(page.locator("main").getByRole("button")).toHaveCount(1);
    } finally {
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });

  test("a regular member cannot create a system student record", async ({ page, context }) => {
    const email = `e2e-students-member-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId();
    await loginAs(context, { email, name: "E2E Member", status: "active", cohortCode: studentId.slice(0, 2) });
    await ensureTestCohortForStudentId(studentId);

    try {
      const response = await page.request.post("/api/admin/system/students", {
        form: { studentId, fullName: "E2E Forbidden" },
      });
      expect(response.status()).toBe(403);
    } finally {
      await deleteStudentRecord(studentId);
      await deleteMockUser(email);
    }
  });
});
