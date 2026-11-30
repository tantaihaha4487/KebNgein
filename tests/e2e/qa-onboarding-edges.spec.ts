import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { authErrorPageMessages } from "@/i18n/messages/th/auth/app";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

const authErrorMessages = {
  InvalidDomain: "กรุณาเข้าสู่ระบบด้วยบัญชี UBU (@ubu.ac.th)",
  EmailNotVerified: "อีเมล Google ของคุณยังไม่ได้ยืนยัน กรุณายืนยันอีเมลกับ Google แล้วลองเข้าสู่ระบบอีกครั้ง",
  AccessDenied: authErrorPageMessages.accessDenied,
  ServerError: "ระบบเข้าสู่ระบบขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง",
  AccountEmailConflict: authErrorPageMessages.accountEmailConflict,
  Configuration: "ระบบเข้าสู่ระบบขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง",
  Verification: "ลิงก์ยืนยันตัวตนหมดอายุหรือไม่ถูกต้อง กรุณาลองเข้าสู่ระบบใหม่",
} as const;

const defaultAuthErrorMessage = "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง";

async function acceptPdpa(page: Page): Promise<void> {
  await page.goto("/onboarding");
  await expect(page.getByText("ยินยอมนโยบายความเป็นส่วนตัว (PDPA)", { exact: true })).toBeVisible();
  await page.getByRole("checkbox", {
    name: "ฉันรับทราบและยินยอมให้ระบบจัดเก็บและใช้ข้อมูลตามที่ระบุข้างต้น",
  }).check();
  await page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" }).click();
  await expect(page).toHaveURL(/\/onboarding\/student-id$/);
}

test.describe("QA: authentication and onboarding edge routes", () => {
  test("auth error codes render their safe messages and return to the landing page", async ({ page }) => {
    for (const [code, message] of Object.entries(authErrorMessages)) {
      await page.goto(`/auth/error?error=${code}`);
      await expect(page.getByRole("heading", { name: "เข้าสู่ระบบไม่สำเร็จ", level: 1 })).toBeVisible();
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "กลับไปหน้าเข้าสู่ระบบ" })).toHaveAttribute("href", "/");
    }

    await page.goto("/auth/error?error=UnknownCode");
    await expect(page.getByRole("heading", { name: "เข้าสู่ระบบไม่สำเร็จ", level: 1 })).toBeVisible();
    await expect(page.getByText(defaultAuthErrorMessage, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "กลับไปหน้าเข้าสู่ระบบ" })).toHaveAttribute("href", "/");

    await page.getByRole("link", { name: "กลับไปหน้าเข้าสู่ระบบ" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "KebNgein เก็บเงิน", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "เข้าสู่ระบบด้วย Google" })).toBeVisible();
  });

  test("an unknown URL shows the not-found page and returns home", async ({ page, context }) => {
    const email = `e2e-qa-onboarding-not-found-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E QA Not Found", status: "active" });

    try {
      await page.goto("/qa-route-that-does-not-exist");

      await expect(page.getByRole("heading", { name: "ไม่พบหน้าที่ต้องการ", level: 1 })).toBeVisible();
      await expect(page.getByText("หน้านี้อาจถูกลบไปแล้ว หรือคุณไม่มีสิทธิ์เข้าถึง", { exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "กลับหน้าหลัก" })).toHaveAttribute("href", "/");

      // An active account is required to reach the app-level not-found page. Clear
      // that disposable session before checking the link's public landing target.
      await context.clearCookies();
      await page.getByRole("link", { name: "กลับหน้าหลัก" }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("heading", { name: "KebNgein เก็บเงิน", level: 1 })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });

  test("malformed student IDs redirect back with server validation feedback", async ({ page, context }) => {
    const email = `e2e-qa-onboarding-malformed-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E QA Malformed ID", status: "onboarding" });

    try {
      await acceptPdpa(page);
      const studentId = page.getByLabel("รหัสนักศึกษา");
      await studentId.fill("1234567890x");
      await page.getByRole("button", { name: "ถัดไป" }).click();

      await expect(page).toHaveURL(/\/onboarding\/student-id\?error=invalid$/);
      await expect(studentId).toHaveAttribute("aria-invalid", "true");
      await expect(studentId).toHaveAttribute("aria-describedby", "student-id-hint invalid-student-id-error");
      await expect(page.locator("#invalid-student-id-error")).toContainText("รหัสนักศึกษาต้องเป็นตัวเลข 11 หลัก");
      await expect(page.getByRole("heading", { name: "กรอกรหัสนักศึกษา", level: 1 })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });

  test("an empty student ID stays on the step and uses native required validation", async ({ page, context }) => {
    const email = `e2e-qa-onboarding-empty-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E QA Empty ID", status: "onboarding" });

    try {
      await acceptPdpa(page);
      const studentId = page.getByLabel("รหัสนักศึกษา");
      await expect(studentId).toHaveValue("");
      expect(await studentId.evaluate((element) => (element as HTMLInputElement).validity.valueMissing)).toBe(true);

      await page.getByRole("button", { name: "ถัดไป" }).click();

      await expect(page).toHaveURL(/\/onboarding\/student-id$/);
      await expect(studentId).toHaveValue("");
      await expect(page.locator("#invalid-student-id-error")).toHaveCount(0);
      await expect(studentId).toHaveAttribute("required", "");
    } finally {
      await deleteMockUser(email);
    }
  });
});
