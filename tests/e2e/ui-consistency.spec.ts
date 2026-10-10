import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";

// Navigation and short-screen dialog behavior need a real browser, including Base UI focus handling.
test("all admin destinations remain reachable and the current page stays identifiable", async ({ page, context, isMobile }) => {
  await loginAs(context, { email: `e2e-ui-admin-${randomUUID()}@ubu.ac.th`, role: "admin" });
  await page.goto("/admin/settings");
  const nav = page.getByRole("navigation", { name: "เมนูแอดมิน" });
  if (isMobile) {
    const trigger = nav.getByRole("button", { name: /เมนูแอดมิน: ตั้งค่า/ });
    await expect(async () => {
      await trigger.click();
      await expect(page.getByRole("menu")).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(page.getByRole("menuitem")).toHaveCount(8);
    await page.getByRole("menuitem", { name: "รายชื่อนักศึกษา" }).click();
  } else {
    await expect(nav.getByRole("link", { name: "ตั้งค่า" })).toHaveAttribute("aria-current", "page");
    await nav.getByRole("link", { name: "รายชื่อนักศึกษา" }).click();
  }
  await expect(page).toHaveURL(/\/admin\/students$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.keyboard.press("Control+Home");
  await page.getByRole("link", { name: "ไปยังเนื้อหา" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
});

test("member navigation connects personal payments and the shared fund", async ({ page, context, isMobile }) => {
  await loginAs(context, { email: `e2e-ui-member-${randomUUID()}@ubu.ac.th` });
  await page.goto("/dashboard");
  const nav = page.getByRole("navigation", { name: "เมนูสมาชิก" });
  if (isMobile) {
    await expect(async () => {
      await nav.getByRole("button").click();
      await expect(page.getByRole("menu")).toBeVisible({ timeout: 1000 });
    }).toPass();
    await page.getByRole("menuitem", { name: "ยอดเงินกลาง" }).click();
  } else {
    await nav.getByRole("link", { name: "ยอดเงินกลาง" }).click();
  }
  await expect(page).toHaveURL(/\/balance$/);
  await page.getByRole("link", { name: "KebNgein", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("a dialog fits a short viewport and restores focus after Escape", async ({ page, context }) => {
  await loginAs(context, { email: `e2e-ui-dialog-${randomUUID()}@ubu.ac.th`, role: "admin" });
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto("/admin/students");
  const trigger = page.getByRole("button", { name: "เพิ่มนักศึกษา", exact: true });
  await expect(async () => {
    await trigger.click();
    await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1000 });
  }).toPass();
  const dialog = page.getByRole("dialog");
  const box = await dialog.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(420);
  await expect(dialog.getByRole("button", { name: "ปิด", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("empty payment results explain the next step and reset the visible filters", async ({ page, context }) => {
  await loginAs(context, { email: `e2e-ui-empty-${randomUUID()}@ubu.ac.th`, role: "admin" });
  const query = `no-match-${randomUUID()}`;
  await page.goto(`/admin/payments?q=${query}`);
  await expect(page.getByLabel("ชื่อ / รหัสนักศึกษา")).toHaveValue(query);
  await expect(page.getByText("ไม่พบรายการ", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "ดูรายการทั้งหมด" }).click();
  await expect(page).toHaveURL(/\/admin\/payments$/);
  const filterToggle = page.getByRole("button", { name: /^ตัวกรอง/ });
  if (await filterToggle.isVisible()) {
    await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
    await filterToggle.click();
  }
  await expect(page.getByLabel("ชื่อ / รหัสนักศึกษา")).toHaveValue("");
});
