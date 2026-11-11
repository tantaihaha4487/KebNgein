import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

test.describe("QA: super-admin system settings save errors", () => {
  test("keeps the draft and allows retrying after a save failure", async ({ page, context }) => {
    const email = `e2e-qa-system-save-error-${randomUUID()}@ubu.ac.th`;
    const errorMessage = "ทดสอบบันทึกไม่สำเร็จ";
    let patchRequests = 0;

    await loginAs(context, {
      email,
      name: "E2E QA System Settings Save Error",
      isSuperAdmin: true,
      status: "active",
    });

    await page.route("**/api/admin/system/settings", async (route) => {
      if (route.request().method() !== "PATCH") {
        await route.continue();
        return;
      }

      patchRequests += 1;
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: errorMessage }),
      });
    });

    try {
      await page.goto("/admin/system/settings");

      const appNameInput = page.getByLabel("ชื่อแอป PWA");
      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า", exact: true });
      const updatedName = `QA error ${randomUUID().slice(0, 8)}`;

      await appNameInput.fill(updatedName);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await expect(saveButton).toBeEnabled();

      await saveButton.click();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: errorMessage }).last()).toBeVisible();
      await expect.poll(() => patchRequests).toBe(1);
      await expect(appNameInput).toHaveValue(updatedName);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await expect(saveButton).toBeEnabled();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกการตั้งค่าระบบแล้ว" })).toHaveCount(0);

      await saveButton.click();
      await expect.poll(() => patchRequests).toBe(2);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: errorMessage }).last()).toBeVisible();
      await expect(appNameInput).toHaveValue(updatedName);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await expect(saveButton).toBeEnabled();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกการตั้งค่าระบบแล้ว" })).toHaveCount(0);
    } finally {
      await deleteMockUser(email);
    }
  });
});
