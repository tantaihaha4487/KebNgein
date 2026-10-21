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
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/onboarding");

    const accountEmail = page.getByText(email, { exact: true });
    const expectedDisplay = (page.viewportSize()?.width ?? 1280) < 640 ? "block" : "inline";
    await expect(accountEmail).toHaveCSS("display", expectedDisplay);

    const consentSummary = page.getByRole("region", { name: "สรุปการใช้ข้อมูลส่วนบุคคล" });
    await expect(consentSummary.getByRole("listitem")).toHaveCount(3);
    await expect(consentSummary).toContainText("บัญชี Google อีเมล ชื่อ รหัสนักศึกษา");
    await expect(consentSummary).toContainText("ติดตามการชำระ ตรวจสลิป และจัดทำรายงาน");
    await expect(consentSummary).toContainText("วิธีขอลบหรือส่งออกข้อมูลยังไม่ระบุ");

    const consentCheckbox = page.getByRole("checkbox", {
      name: "ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น",
    });
    const continueButton = page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" });
    await expect(consentCheckbox).toBeInViewport();
    await expect(continueButton).toBeInViewport();

    const fullTextDisclosure = page.getByText("อ่านฉบับเต็ม", { exact: true });
    // The region is hidden inside native <details> until the summary is expanded, so
    // locate it in the DOM rather than the accessibility tree while it is collapsed.
    const consentRegion = page.locator('[role="region"][aria-label="ข้อความแจ้งการเก็บและใช้ข้อมูลส่วนบุคคล"]');
    await expect(fullTextDisclosure).toBeVisible();
    await expect(consentRegion).not.toBeVisible();
    await expect(consentRegion).toHaveAttribute("tabindex", "0");
    await fullTextDisclosure.focus();
    await page.keyboard.press("Enter");
    await expect(consentRegion).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(consentRegion).toBeFocused();
    await expect(consentRegion).toHaveCSS("outline-style", "solid");
    await expect(consentRegion).toHaveCSS("outline-width", "3px");

    const consentLabel = consentCheckbox.locator("xpath=..");
    expect((await consentLabel.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const checkboxBox = await consentCheckbox.boundingBox();
    const expectedCheckboxSize = (page.viewportSize()?.width ?? 1280) < 640 ? 24 : 18;
    expect(Math.round(checkboxBox?.width ?? 0)).toBe(expectedCheckboxSize);
    expect(Math.round(checkboxBox?.height ?? 0)).toBe(expectedCheckboxSize);

    await consentCheckbox.check();
    await page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" }).click();
    await expect(page).toHaveURL(/\/onboarding\/student-id$/);
    await expect(page.getByText("กรอกรหัสนักศึกษา", { exact: true }).filter({ visible: true })).toBeVisible();
  });

  for (const failure of ["network", "json"] as const) {
    test(`status refresh shows a Thai recovery message after ${failure} failure`, async ({ page, context }) => {
      const email = `e2e-refresh-failure-${randomUUID()}@ubu.ac.th`;
      await loginAs(context, { email, name: "E2E Refresh Failure", status: "pending" });

      try {
        await page.goto("/onboarding/pending");
        const refreshButton = page.getByRole("button", { name: "ตรวจสอบสถานะอีกครั้ง" });
        await expect(refreshButton).toBeEnabled();
        await expect(page.getByText(/ผู้ดูแลระบบจะตรวจสอบรหัสนักศึกษาและคำขอของคุณ/)).toBeVisible();
        await expect(page.getByText(/ไม่มีอีเมลแจ้งผลอัตโนมัติ/)).toBeVisible();
        let postCount = 0;
        await page.route("**/api/auth/session*", async (route) => {
          if (route.request().method() !== "POST") {
            await route.continue();
            return;
          }
          postCount += 1;
          if (failure === "network") {
            await route.abort();
          } else {
            await route.fulfill({ status: 200, contentType: "application/json", body: "{" });
          }
        });

        const recoveryMessage = page
          .getByText("ตรวจสอบสถานะไม่สำเร็จ โปรดลองอีกครั้ง")
          .filter({ visible: true })
          .first();
        await refreshButton.click();
        await expect.poll(() => postCount).toBe(1);
        await expect(recoveryMessage).toBeVisible();
        await expect(refreshButton).toBeEnabled();
      } finally {
        await deleteMockUser(email);
      }
    });
  }

  test("a disabled account is redirected to a dedicated disabled-account page, not the PDPA consent screen", async ({
    page,
    context,
  }) => {
    const email = `e2e-disabled-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Disabled", status: "disabled" });

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/onboarding\/disabled$/);
    await expect(page.getByText("บัญชีถูกปิดใช้งาน")).toBeVisible();
    await expect(page.getByRole("button", { name: "ออกจากระบบ / เปลี่ยนบัญชี" })).toBeVisible();
    await expect(page.getByText(/ติดต่อผู้ดูแลรุ่นผ่านช่องทางที่คุณใช้อยู่/)).toBeVisible();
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
    const rejectedStudentId = page.getByLabel("กรอกรหัสนักศึกษาใหม่อีกครั้ง");
    await expect(rejectedStudentId).toHaveValue(studentId);
    await expect(rejectedStudentId).toHaveAttribute("aria-describedby", "student-id-guidance");
    await expect(rejectedStudentId).toHaveClass(/border-warning\/60/);
    await expect(page.getByText(/สาเหตุที่พบบ่อยคือพิมพ์ผิดหรือรหัสไม่ตรงรุ่น/)).toBeVisible();
    await expect(page.getByText(/หากรหัสถูกต้องแล้ว โปรดติดต่อผู้ดูแลรุ่นผ่านช่องทางที่คุณใช้อยู่/)).toBeVisible();

    // Retry: resubmitting a fresh (unseeded) student ID should send them back to pending.
    const retryStudentId = randomStudentId();
    await ensureTestCohortForStudentId(retryStudentId);
    await page.getByLabel("กรอกรหัสนักศึกษาใหม่อีกครั้ง").fill(retryStudentId);
    await page.getByRole("button", { name: "ส่งคำขออีกครั้ง" }).click();
    await expect(page).toHaveURL(/\/onboarding\/pending$/);
    await deleteMockUser(email);
  });
});
