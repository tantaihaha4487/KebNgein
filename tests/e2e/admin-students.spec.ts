import { randomUUID } from "node:crypto";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { clickUntilVisible } from "./helpers/ui";
import { createAvailableStudentRecord, createLinkedStudentRecord, deleteStudentRecord } from "./helpers/student-record";

/**
 * The confirm button natively POSTs and the route 303s back to the same /admin/students URL,
 * so there is no URL change to wait on. Asserting mid-reload can catch the outgoing and the
 * incoming document's rows together; wait for the POST and the replacement page to load.
 */
async function submitToggle(page: Page, confirmButton: Locator): Promise<void> {
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/toggle-status") && response.request().method() === "POST"),
    confirmButton.click(),
  ]);
  await page.waitForLoadState("load");
}

function randomStudentId(): string {
  return Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("");
}

async function loginAsAdmin(context: import("@playwright/test").BrowserContext): Promise<void> {
  await loginAs(context, {
    email: `e2e-students-admin-${randomUUID()}@ubu.ac.th`,
    name: "E2E Students Admin",
    role: "admin",
    status: "active",
  });
}

test.describe("admin student records", () => {
  test("admin can add a student manually", async ({ page, context }) => {
    await loginAsAdmin(context);
    const studentId = randomStudentId();

    try {
      await page.goto("/admin/students");
      await page.getByRole("button", { name: "เพิ่มนักศึกษา" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("รหัสนักศึกษา").fill(studentId);
      await dialog.getByLabel("ชื่อ-นามสกุล").fill("E2E Manual Add");
      await dialog.getByRole("button", { name: "เพิ่มนักศึกษา" }).click();

      await expect(page).toHaveURL(/\/admin\/students$/);
      await expect(page.locator("tbody tr").filter({ hasText: studentId })).toContainText("E2E Manual Add");
    } finally {
      await deleteStudentRecord(studentId);
    }
  });

  test("admin can edit an unlinked student's info, including studentId", async ({ page, context }) => {
    await loginAsAdmin(context);
    const studentId = randomStudentId();
    const newStudentId = randomStudentId();
    await createAvailableStudentRecord({ studentId, fullName: "E2E Original Name" });

    try {
      await page.goto("/admin/students");
      const row = page.locator("tbody tr").filter({ hasText: studentId });
      await row.getByRole("button", { name: "แก้ไข" }).click();

      const studentIdInput = page.getByLabel("รหัสนักศึกษา");
      await expect(studentIdInput).toBeEnabled();
      await studentIdInput.fill(newStudentId);
      await page.getByLabel("ชื่อ-นามสกุล").fill("E2E Updated Name");
      await page.getByRole("button", { name: "บันทึกการแก้ไข" }).click();

      await expect(page).toHaveURL(/\/admin\/students$/);
      await expect(page.locator("tbody tr").filter({ hasText: newStudentId })).toContainText("E2E Updated Name");
      await expect(page.locator("tbody tr").filter({ hasText: studentId })).toHaveCount(0);
    } finally {
      await deleteStudentRecord(studentId);
      await deleteStudentRecord(newStudentId);
    }
  });

  test("studentId field is locked for a linked record", async ({ page, context }) => {
    await loginAsAdmin(context);
    const studentId = randomStudentId();
    await createLinkedStudentRecord({ studentId, fullName: "E2E Linked Student" });

    try {
      await page.goto("/admin/students");
      const row = page.locator("tbody tr").filter({ hasText: studentId });
      await expect(row).toContainText("เชื่อมบัญชีแล้ว");
      await row.getByRole("button", { name: "แก้ไข" }).click();

      await expect(page.getByLabel("รหัสนักศึกษา")).toBeDisabled();
    } finally {
      await deleteStudentRecord(studentId);
    }
  });

  test("admin can deactivate and reactivate a student", async ({ page, context }) => {
    await loginAsAdmin(context);
    const studentId = randomStudentId();
    await createAvailableStudentRecord({ studentId, fullName: "E2E Toggle Student" });

    try {
      await page.goto("/admin/students");
      let row = page.locator("tbody tr").filter({ hasText: studentId });
      const confirmButton = page.getByRole("button", { name: "ยืนยัน" });
      await clickUntilVisible(row.getByRole("button", { name: "ปิดใช้งาน" }), confirmButton);
      await submitToggle(page, confirmButton);

      row = page.locator("tbody tr").filter({ hasText: studentId });
      await expect(row).toContainText("ปิดใช้งาน");

      await clickUntilVisible(row.getByRole("button", { name: "เปิดใช้งาน" }), confirmButton);
      await submitToggle(page, confirmButton);

      row = page.locator("tbody tr").filter({ hasText: studentId });
      await expect(row).toContainText("พร้อมเชื่อมบัญชี");
    } finally {
      await deleteStudentRecord(studentId);
    }
  });

  test("CSV import: valid file imports all rows", async ({ page, context }) => {
    await loginAsAdmin(context);
    const id1 = randomStudentId();
    const id2 = randomStudentId();
    const csv = `studentId,fullName\n${id1},E2E CSV One\n${id2},E2E CSV Two`;

    try {
      await page.goto("/admin/students");
      await page.getByRole("button", { name: "นำเข้า CSV" }).click();
      await page.locator('#csv-file').setInputFiles({
        name: "students.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv, "utf-8"),
      });
      await page.getByRole("button", { name: "นำเข้าไฟล์" }).click();

      await expect(page.getByText("นำเข้านักศึกษาสำเร็จ 2 รายการ")).toBeVisible();
      await expect(page.locator("tbody tr").filter({ hasText: id1 })).toContainText("E2E CSV One");
      await expect(page.locator("tbody tr").filter({ hasText: id2 })).toContainText("E2E CSV Two");
    } finally {
      await deleteStudentRecord(id1);
      await deleteStudentRecord(id2);
    }
  });

  test("CSV import: a row already in the database rejects the whole file", async ({ page, context }) => {
    await loginAsAdmin(context);
    const existingId = randomStudentId();
    const newId = randomStudentId();
    await createAvailableStudentRecord({ studentId: existingId, fullName: "E2E Existing" });
    const csv = `studentId,fullName\n${existingId},E2E Existing Dup\n${newId},E2E Should Not Import`;

    try {
      await page.goto("/admin/students");
      await page.getByRole("button", { name: "นำเข้า CSV" }).click();
      await page.locator('#csv-file').setInputFiles({
        name: "students.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv, "utf-8"),
      });
      await page.getByRole("button", { name: "นำเข้าไฟล์" }).click();

      await expect(page.getByText(/รหัสนักศึกษามีอยู่ในระบบแล้ว/)).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(page.locator("tbody tr").filter({ hasText: newId })).toHaveCount(0);
    } finally {
      await deleteStudentRecord(existingId);
      await deleteStudentRecord(newId);
    }
  });
});
