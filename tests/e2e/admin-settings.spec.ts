import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { randomTestCohortCode } from "./helpers/db";

test.describe("admin settings", () => {
  test("non-admin is redirected away from the settings page", async ({ page, context }) => {
    const email = `e2e-settings-member-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Member", status: "active" });
    await page.goto("/admin/65/settings");
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("admin sees settings sections and client-side validation blocks bad input", async ({ page, context }) => {
    const email = `e2e-settings-admin-${randomUUID()}@ubu.ac.th`;
    const cohortCode = randomTestCohortCode();
    await loginAs(context, { email, name: "E2E Settings Admin", isGroupAdmin: true, cohortCode, status: "active" });
    await page.goto(`/admin/${cohortCode}/settings`);

    await expect(page.getByRole("heading", { name: "ตั้งค่ารุ่น" })).toBeVisible();
    await expect(page.getByText("PromptPay", { exact: true })).toBeVisible();
    await expect(page.getByText("เทมเพลตอีเมล", { exact: true })).toBeVisible();

    const switches = page.getByRole("switch");
    await expect(switches).toHaveCount(3);
    await expect(page.getByRole("switch", { name: "แจ้งเตือนแอดมินเมื่อมีการส่งสลิป" }))
      .toHaveAccessibleDescription("ส่งอีเมลแจ้งแอดมินทุกครั้งที่สมาชิกอัปโหลดสลิปใหม่");
    await expect(page.getByRole("switch", { name: "ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที" }))
      .toHaveAccessibleDescription("มีผลกับรายการที่ระบบสร้างจากรอบประจำเท่านั้น รายการเร่งด่วนจะส่งทันทีเสมอ");
    await expect(page.getByRole("switch", { name: "รวมแอดมินในรายการเก็บเงิน" }))
      .toHaveAccessibleDescription(/เฉพาะแอดมินที่เชื่อมรหัสนักศึกษาแล้วเท่านั้น/);

    const promptPayInput = page.getByLabel("PromptPay ID");
    await promptPayInput.fill("not-a-valid-id");
    const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
    await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
    await expect(saveRegion).toBeVisible();
    await expect(page.getByText(/PromptPay ID ต้องเป็นเบอร์โทร/)).toBeVisible();
    await expect(page.getByRole("button", { name: "บันทึกการตั้งค่า" })).toBeDisabled();

    await promptPayInput.fill("0812345678");
    await expect(page.getByText(/PromptPay ID ต้องเป็นเบอร์โทร/)).toHaveCount(0);

    const bodyField = page.getByLabel("เนื้อหาอีเมล");
    await bodyField.fill(`${await bodyField.inputValue()}\n{notARealPlaceholder}`);
    await expect(page.getByText("ไม่รู้จักตัวแปร {notARealPlaceholder}")).toBeVisible();
    await expect(page.getByRole("button", { name: "บันทึกการตั้งค่า" })).toBeDisabled();
  });

  test("the PromptPay QR preview tracks the ID being typed", async ({ page, context }) => {
    const email = `e2e-settings-qr-${randomUUID()}@ubu.ac.th`;
    const cohortCode = randomTestCohortCode();
    await loginAs(context, { email, name: "E2E Settings QR", isGroupAdmin: true, cohortCode, status: "active" });
    await page.goto(`/admin/${cohortCode}/settings`);

    const promptPayInput = page.getByLabel("PromptPay ID");
    const qr = page.getByRole("img", { name: /^ตัวอย่าง QR PromptPay/ });

    // A half-typed or malformed ID must not render a QR — a scannable code for the wrong
    // account is worse than no code, because it looks like confirmation.
    await promptPayInput.fill("08123");
    await expect(qr).toHaveCount(0);
    await expect(page.getByText("กรอก PromptPay ID เพื่อดูตัวอย่าง")).toBeVisible();

    await promptPayInput.fill("0812345678");
    await expect(qr).toBeVisible();
    await expect(qr).toHaveAttribute("alt", "ตัวอย่าง QR PromptPay สำหรับ 0812345678");
    // Flags that what's on screen isn't what the app is billing with yet.
    await expect(page.getByText("ยังไม่บันทึก", { exact: true })).toBeVisible();

    // 13-digit national IDs are the other accepted form.
    await promptPayInput.fill("1234567890123");
    await expect(qr).toHaveAttribute("alt", "ตัวอย่าง QR PromptPay สำหรับ 1234567890123");

    await promptPayInput.fill("");
    await expect(qr).toHaveCount(0);

    await promptPayInput.fill("081-234-5678");
    await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation.getByRole("heading", { name: "ยืนยันการเปลี่ยน PromptPay ID?" })).toBeVisible();
    await confirmation.getByRole("button", { name: "ยืนยันบันทึก" }).click();
    const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
    await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
    await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(0);
    await expect(page.locator("#promptPayId")).toHaveValue("0812345678");
    await expect(page.getByText("ยังไม่บันทึก", { exact: true })).toHaveCount(0);
  });

  test("group admin sees an inline saved state beside the save control", async ({ page, context }) => {
    const email = `e2e-settings-inline-${randomUUID()}@ubu.ac.th`;
    const cohortCode = randomTestCohortCode();
    await loginAs(context, { email, name: "E2E Settings Inline", isGroupAdmin: true, cohortCode, status: "active" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/${cohortCode}/settings`);

    const sectionNav = page.getByRole("navigation", { name: "ส่วนการตั้งค่ารุ่น" });
    await expect(sectionNav.getByRole("link")).toHaveCount(4);
    const sections = [
      { label: "PromptPay", id: "settings-promptpay" },
      { label: "เทมเพลตอีเมล", id: "settings-email" },
      { label: "การเก็บเงิน", id: "settings-collections" },
      { label: "กองกลาง", id: "settings-treasury" },
    ];
    for (const { label, id } of sections) {
      await sectionNav.getByRole("link", { name: label, exact: true }).click();
      const target = page.locator(`#${id}`);
      await expect(target).toBeVisible();
      const targetTop = await target.evaluate((element) => element.getBoundingClientRect().top);
      const stickyHeader = (await page.locator("[data-admin-shell] > header").boundingBox())!;
      const stickyHeaderBottom = stickyHeader.y + stickyHeader.height;
      expect(targetTop).toBeGreaterThanOrEqual(stickyHeaderBottom - 1);
    }

    const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
    const toggle = page.getByRole("switch", { name: "ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที" });
    const originalValue = await toggle.getAttribute("aria-checked");

    try {
      await toggle.click();
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(0);
    } finally {
      if (await toggle.getAttribute("aria-checked") !== originalValue) {
        await toggle.click();
        const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });
        if (await saveButton.isVisible()) {
          await saveButton.click();
          await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
        }
      }
    }
  });

  // Guarded to a single project since AppSettings is a global singleton — running this
  // save-and-revert flow from both desktop/mobile projects concurrently would race.
  test("super admin can save a system display-name change and it persists", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings write — run once");

    const email = `e2e-settings-save-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Settings Save", isSuperAdmin: true, status: "active" });
    await page.goto("/admin/system/settings");

    const appNameInput = page.getByLabel("ชื่อแอป PWA");
    const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
    const original = await appNameInput.inputValue();
    const updated = `${original}-e2e-${Date.now()}`;
    const submitted = `  ${updated}  `;

    try {
      await appNameInput.fill(submitted);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");
      await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(0);
      await expect(appNameInput).toHaveValue(updated);

      await page.reload();
      await expect(page.getByLabel("ชื่อแอป PWA")).toHaveValue(updated);
    } finally {
      await appNameInput.fill(original);
      await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");
    }
  });
});
