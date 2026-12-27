import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { test, expect, type Page } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { expectCenteredOnboardingPanel } from "./helpers/onboarding-layout";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { deleteMockUser } from "./helpers/billing";
import { connectE2eDb, ensureTestCohortForStudentId, randomTestStudentId } from "./helpers/db";
import { AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";

function randomStudentId(): string {
  return randomTestStudentId();
}

async function acceptPdpa(page: Page): Promise<void> {
  await page.goto("/onboarding");
  // Keep the legal step's visible title in the expected route before continuing.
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
    await expectCenteredOnboardingPanel(page);

    const consentSummary = page.getByRole("region", { name: "สรุปการใช้ข้อมูลส่วนบุคคล" });
    await expect(consentSummary.getByRole("listitem")).toHaveCount(3);
    await expect(consentSummary).toContainText("เก็บ Google, อีเมล, รหัสนักศึกษา");
    await expect(consentSummary).toContainText("Google/Resend");
    await expect(consentSummary).toContainText("ไม่เกิน 1 ปีหลังปิดรุ่น");
    await expect(consentSummary).toContainText("ยังไม่มีปุ่มลบในแอป");

    const consentCheckbox = page.getByRole("checkbox", {
      name: "ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น",
    });
    const continueButton = page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" });
    const signOutButton = page.getByRole("button", { name: "ออกจากระบบ" });
    await expect(consentCheckbox).toBeInViewport();
    await expect(continueButton).toBeInViewport();
    // Continue stays disabled, with the reason beside it, until consent is ticked.
    await expect(continueButton).toBeDisabled();
    await expect(continueButton).toHaveAccessibleDescription("เลือกยินยอมด้านบนก่อน จึงจะกดต่อได้");

    // The full legal text sits behind a native disclosure that expands inline, so it
    // never clips inside a nested scroll box.
    const fullText = page.getByText("อ่านข้อความฉบับเต็ม (เวอร์ชัน 1.1)", { exact: true });
    const consentRegion = page.locator('[role="region"][aria-label="ข้อความแจ้งการเก็บและใช้ข้อมูลส่วนบุคคล"]');
    await expect(consentRegion).not.toBeVisible();
    await signOutButton.focus();
    await page.keyboard.press("Tab");
    await expect(fullText).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(consentRegion).toBeVisible();
    await expect(consentRegion).toContainText("ระบบ KebNgein");
    await expect(consentRegion).toContainText("มาตรา 23");
    await expect(consentRegion).toContainText("ความยินยอมนี้จำกัดเฉพาะการใช้ระบบเก็บเงิน ไม่ครอบคลุมกิจกรรมอื่นของสาขา");
    await expect(consentRegion).toContainText("pdpc.or.th");
    await expect(page.getByRole("link", { name: "เปิดหน้านโยบายความเป็นส่วนตัวและเอกสารอ้างอิง PDPA" })).toBeVisible();
    const regionBox = await consentRegion.evaluate((element) => ({
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
    }));
    expect(regionBox.scrollHeight).toBeLessThanOrEqual(regionBox.clientHeight + 1);
    await page.keyboard.press("Tab");
    await expect(consentCheckbox).toBeFocused();

    const consentLabel = consentCheckbox.locator("xpath=..");
    expect((await consentLabel.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    const checkboxBox = await consentCheckbox.boundingBox();
    const expectedCheckboxSize = (page.viewportSize()?.width ?? 1280) < 640 ? 24 : 18;
    expect(Math.round(checkboxBox?.width ?? 0)).toBe(expectedCheckboxSize);
    expect(Math.round(checkboxBox?.height ?? 0)).toBe(expectedCheckboxSize);

    await consentCheckbox.check();
    await expect(continueButton).toBeEnabled();
    await expect(page.getByText("เลือกยินยอมด้านบนก่อน จึงจะกดต่อได้")).toHaveCount(0);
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
        await expectCenteredOnboardingPanel(page);
        await expect(page.getByText("เมื่อแอดมินอนุมัติ คุณจะเข้าใช้งานได้ทันที", { exact: true })).toBeVisible();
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

  test("status refresh stays pending when the account has no status change", async ({ page, context }) => {
    const email = `e2e-refresh-no-change-${randomUUID()}@ubu.ac.th`;
    let releaseSessionRequest: (() => void) | null = null;
    let sessionRequestSeen: (() => void) | null = null;
    let sessionRequestFinished: (() => void) | null = null;
    let postRequestWasSeen = false;
    const sessionRequestStarted = new Promise<void>((resolve) => {
      sessionRequestSeen = resolve;
    });
    const releaseHeldSessionRequest = new Promise<void>((resolve) => {
      releaseSessionRequest = resolve;
    });
    const sessionRequestHandled = new Promise<void>((resolve) => {
      sessionRequestFinished = resolve;
    });

    await loginAs(context, { email, name: "E2E Refresh No Change", status: "pending", cohortCode: "65" });

    try {
      await page.goto("/onboarding/pending");
      const refreshButton = page.getByRole("button", { name: /^(ตรวจสอบสถานะอีกครั้ง|กำลังตรวจสอบ\.\.\.)$/ });
      await expect(refreshButton).toBeEnabled();

      await page.route("**/api/auth/session*", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }
        postRequestWasSeen = true;
        sessionRequestSeen?.();
        try {
          await releaseHeldSessionRequest;
          await route.continue();
        } finally {
          sessionRequestFinished?.();
        }
      });

      await refreshButton.click();
      await sessionRequestStarted;
      await expect(refreshButton).toBeDisabled();
      await expect(refreshButton).toHaveText("กำลังตรวจสอบ...");

      releaseSessionRequest?.();
      await sessionRequestHandled;
      await expect(refreshButton).toBeEnabled();
      await expect(page).toHaveURL(/\/onboarding\/pending$/);
      await expect(page.getByText("รอแอดมินตรวจสอบ", { exact: true })).toBeVisible();
      await expect(page.getByText("ยังรอแอดมินตรวจสอบอยู่", { exact: true })).toBeVisible();
    } finally {
      releaseSessionRequest?.();
      if (postRequestWasSeen) await sessionRequestHandled;
      await page.unroute("**/api/auth/session*");
      await deleteMockUser(email);
    }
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
    await expectCenteredOnboardingPanel(page);
    await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();
    await expect(page.getByText("ติดต่อแอดมินรุ่น หรือเปลี่ยนบัญชี Google", { exact: true })).toBeVisible();
    await expect(page.getByText("ยินยอมนโยบายความเป็นส่วนตัว (PDPA)")).not.toBeVisible();
  });

  test("a blocked account gets the system admin contact as its next step", async ({ page, context }) => {
    await connectE2eDb();
    const contactUrl = "https://line.me/ti/g2/kebngein-e2e";
    const before = await AppSettingsModel.findById(APP_SETTINGS_ID, { supportContact: 1 }).lean();
    await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, { $set: { supportContact: contactUrl } }, { upsert: true });
    const email = `e2e-disabled-contact-${randomUUID()}@ubu.ac.th`;
    try {
      await loginAs(context, { email, name: "E2E Disabled Contact", status: "disabled" });
      await page.goto("/onboarding/disabled");
      const contactLink = page.getByRole("link", { name: /ติดต่อแอดมิน/ });
      await expect(contactLink).toHaveAttribute("href", contactUrl);
      await expect(contactLink).toHaveAttribute("target", "_blank");
      await expect(contactLink).toHaveAttribute("rel", /noopener/);
      await expect(page.getByText(contactUrl, { exact: true })).toBeVisible();
    } finally {
      await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, { $set: { supportContact: before?.supportContact ?? "" } });
      await deleteMockUser(email);
    }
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
      await expectCenteredOnboardingPanel(page);

      await page.getByLabel("รหัสนักศึกษา").fill(studentId);
      await page.getByRole("button", { name: "ถัดไป" }).click();

      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("heading", { name: "ภาพรวม" })).toBeVisible({ timeout: 15_000 });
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
    const adminEmail = `e2e-admin-approver-${randomUUID()}@ubu.ac.th`;
    try {
      await ensureTestCohortForStudentId(studentId);

      const pendingUserId = await loginAs(context, { email, name: "E2E Approve Me", status: "onboarding" });
      await acceptPdpa(page);
      await page.getByLabel("รหัสนักศึกษา").fill(studentId);
      await page.getByRole("button", { name: "ถัดไป" }).click();
      await expect(page).toHaveURL(/\/onboarding\/pending$/);
      await expect(page.getByText("รอแอดมินตรวจสอบ", { exact: true }).filter({ visible: true })).toBeVisible();

      const adminContext = await browser.newContext();
      try {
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
    } finally {
      await deleteMockUser(adminEmail);
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });

  test("admin can reject a pending user, who then sees the reason and can retry", async ({
    page,
    context,
    browser,
  }, testInfo) => {
    const email = `e2e-reject-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId();
    const retryStudentId = randomStudentId();
    const adminEmail = `e2e-admin-rejector-${randomUUID()}@ubu.ac.th`;
    const reason = "รหัสนักศึกษาไม่ตรงกับข้อมูลที่มี";

    try {
      const pendingUserId = await loginAs(context, { email, name: "E2E Reject Me", status: "onboarding" });
      await acceptPdpa(page);
      await page.getByLabel("รหัสนักศึกษา").fill(studentId);
      await page.getByRole("button", { name: "ถัดไป" }).click();
      await expect(page).toHaveURL(/\/onboarding\/pending$/);

      const adminContext = await browser.newContext();
      try {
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
      await expectCenteredOnboardingPanel(page);
      const rejectedStudentId = page.getByLabel("รหัสนักศึกษา");
      await expect(rejectedStudentId).toHaveValue(studentId);
      await expect(rejectedStudentId).toHaveAttribute("aria-describedby", "student-id-guidance");
      await expect(rejectedStudentId).toHaveClass(/border-warning\/60/);
      await expect(page.getByText("11 หลัก เช่น 65123456789 · เลข 2 หลักแรกต้องตรงกับรุ่น", { exact: true })).toBeVisible();

      await rejectedStudentId.fill("123");
      const invalidRetryResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/onboarding/student-id") && response.request().method() === "POST",
      );
      await page.getByRole("button", { name: "ส่งอีกครั้ง" }).click();
      const invalidResponse = await invalidRetryResponse;
      expect(invalidResponse.status()).toBe(303);
      const invalidLocation = new URL(invalidResponse.headers().location!, invalidResponse.url());
      expect(`${invalidLocation.pathname}${invalidLocation.search}`).toBe("/onboarding/rejected?error=invalid");
      await expect(page).toHaveURL(/\/onboarding\/rejected\?error=invalid$/);
      await expect(rejectedStudentId).toHaveValue("");
      await expect(rejectedStudentId).toHaveAttribute("aria-invalid", "true");
      await expect(rejectedStudentId).toHaveAttribute(
        "aria-describedby",
        "student-id-guidance invalid-student-id-error",
      );
      await expect(page.locator("#student-id-guidance")).toBeVisible();
      await expect(page.locator("#invalid-student-id-error")).toHaveText("รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก");
      if (testInfo.project.name === "desktop-chromium") {
        const screenshotPath = resolve(
          process.cwd(),
          "artifacts/qa-e2e-20261023/evidence/D-07-rejected-retry-invalid-fixed.png",
        );
        await mkdir(dirname(screenshotPath), { recursive: true });
        await page.screenshot({ path: screenshotPath, fullPage: true });
      }

      // Retry: resubmitting a fresh (unseeded) student ID should send them back to pending.
      await ensureTestCohortForStudentId(retryStudentId);
      await rejectedStudentId.fill(retryStudentId);
      await page.getByRole("button", { name: "ส่งอีกครั้ง" }).click();
      await expect(page).toHaveURL(/\/onboarding\/pending$/);
    } finally {
      await deleteMockUser(adminEmail);
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
      await deleteStudentRecord(retryStudentId);
    }
  });

  test("public /privacy page displays PDPA v1.2 notice, real references, central email fallback, and local PDF downloads without login", async ({
    page,
    request,
  }) => {
    await connectE2eDb();
    const before = await AppSettingsModel.findById(APP_SETTINGS_ID, { supportContact: 1 }).lean();
    try {
      await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, { $set: { supportContact: "" } }, { upsert: true });

      await page.goto("/");
      const privacyLink = page.getByRole("link", { name: "นโยบายความเป็นส่วนตัวและประกาศ PDPA" });
      await expect(privacyLink).toBeVisible();
      await privacyLink.click();

      await expect(page).toHaveURL(/\/privacy$/);
      await expect(page.getByRole("heading", { name: "นโยบายความเป็นส่วนตัว (PDPA)" })).toBeVisible();
      await expect(page.getByText("เวอร์ชัน 1.2 · อัปเดต 27 ธันวาคม 2569")).toBeVisible();
      await expect(page.getByRole("heading", { name: "กิจกรรมการศึกษาและกิจกรรมภายในสาขา DSSI (วัตถุประสงค์แยก)" })).toBeVisible();
      await expect(page.getByText(/ความยินยอมเพื่อใช้ระบบเก็บเงินไม่ครอบคลุมกิจกรรมอื่นของสาขา/)).toBeVisible();
      await expect(page.getByText(/ไม่ใช่การอนุญาตให้ส่งออกรายชื่อโดยอัตโนมัติ/)).toBeVisible();
      await expect(page.getByText("1. ผู้ควบคุมข้อมูลส่วนบุคคล (Data Controller — มาตรา 23(5))")).toBeVisible();
      await expect(page.locator('a[href="mailto:support@otamunic.app"]').first()).toBeVisible();
      await expect(page.getByText("support@otamunic.app", { exact: true }).first()).toBeVisible();
      await expect(page.getByRole("link", { name: "เปิดเมนูแจ้งปัญหา (/support)" })).toHaveCount(0);
      await expect(page.getByText("8. แหล่งอ้างอิงและเอกสารทางการ")).toBeVisible();
      await expect(page.getByText("พระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 (ฉบับราชกิจจานุเบกษา)")).toBeVisible();

      // When supportContact is configured to a non-email channel (e.g. LINE link), central email remains visible too.
      const lineUrl = "https://line.me/ti/g2/kebngein-privacy-e2e";
      await AppSettingsModel.updateOne(
        { _id: APP_SETTINGS_ID },
        { $set: { supportContact: lineUrl } },
        { upsert: true },
      );
      await page.reload();
      await expect(page.locator(`a[href="${lineUrl}"]`)).toBeVisible();
      await expect(page.locator('a[href="mailto:support@otamunic.app"]').first()).toBeVisible();

      for (const pdfPath of [
        "/privacy-docs/pdpa-act-2562.pdf",
        "/privacy-docs/ubu-pdpa-notice-2569.pdf",
        "/privacy-docs/ubu-student-privacy-notice.pdf",
      ]) {
        const res = await request.get(pdfPath);
        expect(res.status()).toBe(200);
        expect(res.headers()["content-type"]).toContain("application/pdf");
      }
    } finally {
      await AppSettingsModel.updateOne(
        { _id: APP_SETTINGS_ID },
        { $set: { supportContact: before?.supportContact ?? "" } },
      );
    }
  });
});
