import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";
import { connectE2eDb } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

type SystemSettingsSnapshot = {
  exists: boolean;
  supportContact: string;
  emailSendingEnabled: boolean;
  updatedBy: string | null;
};

async function snapshotSystemSettings(): Promise<SystemSettingsSnapshot> {
  await connectE2eDb();
  const settings = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
  return {
    exists: Boolean(settings),
    supportContact: settings?.supportContact ?? "",
    emailSendingEnabled: settings?.emailSendingEnabled ?? false,
    updatedBy: settings?.updatedBy ? String(settings.updatedBy) : null,
  };
}

async function restoreSystemSettings(snapshot: SystemSettingsSnapshot): Promise<void> {
  await connectE2eDb();
  if (!snapshot.exists) {
    await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
    return;
  }
  await AppSettingsModel.updateOne(
    { _id: APP_SETTINGS_ID },
    {
      $set: {
        supportContact: snapshot.supportContact,
        emailSendingEnabled: snapshot.emailSendingEnabled,
        updatedBy: snapshot.updatedBy,
      },
    },
    { upsert: true },
  );
}

test.describe("QA: super-admin system controls", () => {
  // AppSettings is a system-wide singleton. Keep this file's writes ordered, and
  // run them once on desktop so the desktop/mobile projects cannot race each other.
  test.describe.configure({ mode: "serial" });

  test("invalid support URLs and unsafe addresses keep save disabled", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings validation — run once");

    const email = `e2e-qa-system-validation-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotSystemSettings();
    try {
      await loginAs(context, { email, name: "E2E QA System Validation", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/settings");

      const contactInput = page.locator("#system-support-contact");
      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });

      for (const invalid of [
        { value: "https://", message: "ลิงก์ไม่ถูกต้อง" },
        { value: "javascript:alert(1)", message: "ลิงก์ต้องขึ้นต้นด้วย https:// หรือ mailto:" },
      ]) {
        await contactInput.fill(invalid.value);
        await expect(contactInput).toHaveAttribute("aria-invalid", "true");
        await expect(page.getByText(invalid.message, { exact: true })).toBeVisible();
        await expect(saveButton).toBeDisabled();
      }

      await page.reload();
      await expect(page.locator("#system-support-contact")).toHaveValue(original.supportContact);
    } finally {
      try {
        await restoreSystemSettings(original);
      } finally {
        await deleteMockUser(email);
      }
    }
  });

  test("super admin can save a contact, reset an unsaved edit, and retain the saved value", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings write — run once");

    const email = `e2e-qa-system-save-reset-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotSystemSettings();
    const savedContact = `https://line.me/ti/g2/kebngein-${randomUUID()}`;
    try {
      await loginAs(context, { email, name: "E2E QA System Save Reset", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/settings");

      const contactInput = page.locator("#system-support-contact");
      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });

      await contactInput.fill(`  ${savedContact}  `);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await expect(saveButton).toBeEnabled();
      const saveResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/settings") && response.request().method() === "PATCH",
      );
      await saveButton.click();
      expect((await saveResponse).ok()).toBe(true);
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");
      await expect(contactInput).toHaveValue(savedContact);

      const persisted = await AppSettingsModel.findById(APP_SETTINGS_ID, { supportContact: 1 }).lean();
      expect(persisted?.supportContact).toBe(savedContact);

      const unsavedContact = `draft-${randomUUID()}@ubu.ac.th`;
      await contactInput.fill(unsavedContact);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();
      await expect(contactInput).toHaveValue(savedContact);
      await expect(saveRegion).toHaveCount(0);

      await page.reload();
      await expect(page.locator("#system-support-contact")).toHaveValue(savedContact);
    } finally {
      try {
        await restoreSystemSettings(original);
      } finally {
        await deleteMockUser(email);
      }
    }
  });

  test("super admin switch changes persist after a reload", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings write — run once");

    const email = `e2e-qa-system-switch-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotSystemSettings();
    try {
      await loginAs(context, { email, name: "E2E QA System Switch", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/settings");

      const emailSwitch = page.getByRole("switch", { name: "เปิดการส่งอีเมล" });
      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const originalValue = original.emailSendingEnabled;
      await expect(emailSwitch).toHaveAttribute("aria-checked", String(originalValue));

      await emailSwitch.click();
      await expect(emailSwitch).toHaveAttribute("aria-checked", String(!originalValue));
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");

      await page.reload();
      await expect(page.getByRole("switch", { name: "เปิดการส่งอีเมล" })).toHaveAttribute("aria-checked", String(!originalValue));
      const persisted = await AppSettingsModel.findById(APP_SETTINGS_ID, { emailSendingEnabled: 1 }).lean();
      expect(persisted?.emailSendingEnabled).toBe(!originalValue);
    } finally {
      try {
        await restoreSystemSettings(original);
      } finally {
        await deleteMockUser(email);
      }
    }
  });
});
