import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { deleteMockUser } from "./helpers/billing";
import { ensureTestCohortForStudentId, randomTestStudentId } from "./helpers/db";

function randomStudentId(): string {
  return randomTestStudentId();
}

async function acceptPdpa(page: Page): Promise<void> {
  await page.goto("/onboarding");
  // CardTitle renders a <div>, not a semantic heading — match by text instead.
  await expect(page.getByText("ยินยอมนโยบายความเป็นส่วนตัว (PDPA)")).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" }).click();
  await expect(page).toHaveURL(/\/onboarding\/student-id$/);
}

test.describe("onboarding", () => {
  test("PDPA consent unlocks the student ID step", async ({ page, context }) => {
    const email = `e2e-pdpa-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Pdpa", status: "onboarding" });
    await acceptPdpa(page);
    await expect(page.getByText("กรอกรหัสนักศึกษา", { exact: true }).filter({ visible: true })).toBeVisible();
  });

  test("a disabled account is redirected to a dedicated disabled-account page, not the PDPA consent screen", async ({
    page,
    context,
  }) => {
    const email = `e2e-disabled-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Disabled", status: "disabled" });

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/onboarding\/disabled$/);
    await expect(page.getByText("บัญชีถูกปิดใช้งาน")).toBeVisible();
    await expect(page.getByText("ยินยอมนโยบายความเป็นส่วนตัว (PDPA)")).not.toBeVisible();
  });

  test("student ID matching an available Student Record links and activates the member", async ({
    page,
    context,
  }) => {
    const email = `e2e-match-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId();
    await createAvailableStudentRecord({ studentId, fullName: "E2E Match Student" });

    try {
      await loginAs(context, { email, name: "E2E Match", status: "onboarding" });
      await acceptPdpa(page);

      await page.getByLabel("รหัสนักศึกษา").fill(studentId);
      await page.getByRole("button", { name: "ยืนยันรหัสนักศึกษา" }).click();

      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("heading", { name: /สวัสดี, E2E Match/ })).toBeVisible({ timeout: 15_000 });
    } finally {
      await deleteStudentRecord(studentId);
    }
  });

  test("admin can approve a pending user after a no-match student ID submission", async ({
    page,
    context,
    browser,
  }) => {
    const email = `e2e-approve-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId(); // intentionally not seeded -> no-match -> pending
    await ensureTestCohortForStudentId(studentId);

    const pendingUserId = await loginAs(context, { email, name: "E2E Approve Me", status: "onboarding" });
    await acceptPdpa(page);
    await page.getByLabel("รหัสนักศึกษา").fill(studentId);
    await page.getByRole("button", { name: "ยืนยันรหัสนักศึกษา" }).click();
    await expect(page).toHaveURL(/\/onboarding\/pending$/);
    await expect(page.getByText("รอแอดมินตรวจสอบ", { exact: true }).filter({ visible: true })).toBeVisible();

    const adminContext = await browser.newContext();
    try {
      const adminEmail = `e2e-admin-approver-${randomUUID()}@ubu.ac.th`;
      await loginAs(adminContext, { email: adminEmail, name: "E2E Approver", isSuperAdmin: true, status: "active" });
      const adminPage = await adminContext.newPage();
      const response = await adminPage.request.post(`/api/admin/system/users/${pendingUserId}/approve`, {
        form: { studentId, fullName: "E2E Approve Me" },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(303);
      expect(response.headers()["location"]).toMatch(/\/admin\/system\/pending$/);
    } finally {
      await adminContext.close();
    }

    // Back on the member's still-stale pending page — the JWT hasn't refreshed yet.
    await page.getByRole("button", { name: "ตรวจสอบสถานะอีกครั้ง" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await deleteMockUser(email);
    await deleteStudentRecord(studentId);
  });

  test("admin can reject a pending user, who then sees the reason and can retry", async ({
    page,
    context,
    browser,
  }) => {
    const email = `e2e-reject-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId();
    const reason = "รหัสนักศึกษาไม่ตรงกับข้อมูลที่มี";

    const pendingUserId = await loginAs(context, { email, name: "E2E Reject Me", status: "onboarding" });
    await acceptPdpa(page);
    await page.getByLabel("รหัสนักศึกษา").fill(studentId);
    await page.getByRole("button", { name: "ยืนยันรหัสนักศึกษา" }).click();
    await expect(page).toHaveURL(/\/onboarding\/pending$/);

    const adminContext = await browser.newContext();
    try {
      const adminEmail = `e2e-admin-rejector-${randomUUID()}@ubu.ac.th`;
      await loginAs(adminContext, { email: adminEmail, name: "E2E Rejector", isSuperAdmin: true, status: "active" });
      const adminPage = await adminContext.newPage();
      const response = await adminPage.request.post(`/api/admin/system/users/${pendingUserId}/reject`, {
        form: { reason },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(303);
      expect(response.headers()["location"]).toMatch(/\/admin\/system\/pending$/);
    } finally {
      await adminContext.close();
    }

    await page.getByRole("button", { name: "ตรวจสอบสถานะอีกครั้ง" }).click();
    await expect(page).toHaveURL(/\/onboarding\/rejected$/);
    await expect(page.getByText(reason)).toBeVisible();

    // Retry: resubmitting a fresh (unseeded) student ID should send them back to pending.
    const retryStudentId = randomStudentId();
    await ensureTestCohortForStudentId(retryStudentId);
    await page.getByLabel("กรอกรหัสนักศึกษาใหม่อีกครั้ง").fill(retryStudentId);
    await page.getByRole("button", { name: "ส่งคำขออีกครั้ง" }).click();
    await expect(page).toHaveURL(/\/onboarding\/pending$/);
    await deleteMockUser(email);
  });
});
