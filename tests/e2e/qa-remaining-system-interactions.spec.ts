import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { expect, test } from "@playwright/test";
import { APP_SETTINGS_ID, AppSettingsModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("QA: remaining system-admin interactions", () => {
  test("keeps the CSV dialog open and reports missing required columns", async ({ page, context }) => {
    const adminEmail = `e2e-qa-csv-schema-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, { email: adminEmail, name: "E2E CSV Schema Admin", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/students", { waitUntil: "commit" });
      await page.getByRole("button", { name: "นำเข้า CSV", exact: true }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "นำเข้ารายชื่อนักศึกษาจาก CSV", exact: true })).toBeVisible();
      await dialog.locator("#csv-file").setInputFiles({
        name: "missing-required-column.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("studentId,nickname\n65123456789,ไม่มีชื่อเต็ม\n", "utf8"),
      });

      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/students/import") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      expect((await responsePromise).status()).toBe(400);
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("tbody tr")).toHaveCount(1);
      await expect(dialog.locator("tbody tr").first()).toContainText("ไม่พบคอลัมน์ที่จำเป็น: fullName");
      await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
    } finally {
      await deleteMockUser(adminEmail);
    }
  });

  test("keeps the CSV dialog open and reports an oversized file", async ({ page, context }) => {
    const adminEmail = `e2e-qa-csv-size-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, { email: adminEmail, name: "E2E CSV Size Admin", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/students", { waitUntil: "commit" });
      await page.getByRole("button", { name: "นำเข้า CSV", exact: true }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "นำเข้ารายชื่อนักศึกษาจาก CSV", exact: true })).toBeVisible();
      await dialog.locator("#csv-file").setInputFiles({
        name: "oversized.csv",
        mimeType: "text/csv",
        buffer: Buffer.alloc(2 * 1024 * 1024 + 1, "x"),
      });

      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/students/import") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      expect((await responsePromise).status()).toBe(413);
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("tbody tr")).toHaveCount(1);
      await expect(dialog.locator("tbody tr").first()).toContainText("ไฟล์ CSV ต้องมีขนาดไม่เกิน 2 MB");
    } finally {
      await deleteMockUser(adminEmail);
    }
  });

  test("shows no Group-admin candidates when an active account has no linked student record", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const candidateEmail = `e2e-qa-unlinked-group-admin-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-qa-unlinked-group-admin-actor-${randomUUID()}@ubu.ac.th`;

    try {
      await connectE2eDb();
      await UserModel.create({
        googleId: `mock-${candidateEmail}`,
        email: candidateEmail,
        name: "E2E Unlinked Group-admin Candidate",
        emailVerified: true,
        status: "active",
        isSuperAdmin: false,
        superAdminSource: null,
        isGroupAdmin: false,
        groupId: new Types.ObjectId(cohort.groupId),
        studentRecordId: null,
        isMockUser: true,
      });

      await loginAs(context, {
        email: adminEmail,
        name: "E2E Unlinked Group-admin Actor",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      await page.goto("/admin/system/admins", { waitUntil: "commit" });
      await page.getByRole("tab", { name: /แอดมินรุ่น/ }).click();

      const cohortSelect = page.getByLabel("เลือกรุ่น");
      await expect(cohortSelect).toBeVisible();
      await cohortSelect.selectOption(cohort.groupId);
      await expect(page.getByText("ไม่พบสมาชิกที่เปิดใช้งาน", { exact: true })).toBeVisible();
      await expect(page.getByText(candidateEmail, { exact: true })).toHaveCount(0);
      await expect(page.getByRole("switch")).toHaveCount(0);
    } finally {
      await deleteMockUser(candidateEmail);
      await deleteMockUser(adminEmail);
    }
  });

  test("keeps an empty system app name draft after the server rejects it", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings validation — run once");

    const adminEmail = `e2e-qa-system-empty-name-${randomUUID()}@ubu.ac.th`;
    await connectE2eDb();
    const before = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();

    try {
      await loginAs(context, { email: adminEmail, name: "E2E Empty App Name Admin", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/settings", { waitUntil: "commit" });
      // The input is server-rendered, while the dirty-state action bar is mounted
      // by the client. Let the page hydrate before changing the input.
      await page.waitForLoadState("networkidle");

      const appNameInput = page.getByLabel("ชื่อแอป PWA");
      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า", exact: true });
      await appNameInput.fill("   ");
      await expect(saveButton).toBeEnabled();
      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/settings") && response.request().method() === "PATCH",
      );
      await saveButton.click();
      expect((await responsePromise).status()).toBe(400);

      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "ชื่อแอปต้องมี 1–60 ตัวอักษร" }).last()).toBeVisible();
      await expect(appNameInput).toHaveValue("   ");
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await expect(saveButton).toBeEnabled();

      const persisted = await AppSettingsModel.findById(APP_SETTINGS_ID, { appDisplayName: 1 }).lean();
      expect(persisted?.appDisplayName ?? "KebNgein").toBe(before?.appDisplayName ?? "KebNgein");
    } finally {
      await connectE2eDb();
      if (before) {
        await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, { $set: { appDisplayName: before.appDisplayName } });
      } else {
        await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
      }
      await deleteMockUser(adminEmail);
    }
  });

  test("returns focus to the system menu trigger after Escape", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "system navigation menu focus behavior — run on mobile");

    const adminEmail = `e2e-qa-system-menu-focus-${randomUUID()}@ubu.ac.th`;
    try {
      await loginAs(context, { email: adminEmail, name: "E2E System Menu Focus", isSuperAdmin: true, status: "active" });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/admin/system/settings", { waitUntil: "commit" });
      // The trigger is server-rendered, while the menu items and keyboard
      // handlers are mounted by the client. Wait for hydration before using
      // keyboard navigation.
      await page.waitForLoadState("networkidle");

      const navigation = page.getByRole("navigation", { name: "เมนูระบบ" });
      const trigger = navigation.getByRole("button");
      await trigger.focus();
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitem").first()).toBeVisible();
      await expect(trigger).toHaveAttribute("aria-expanded", "true");

      await page.keyboard.press("Escape");
      await expect(page.getByRole("menuitem").first()).toBeHidden();
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
      await expect(trigger).toBeFocused();
    } finally {
      await deleteMockUser(adminEmail);
    }
  });
});
