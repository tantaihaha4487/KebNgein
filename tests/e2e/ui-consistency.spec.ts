import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { randomTestCohortCode } from "./helpers/db";

test("cohort destinations stay reachable and the active page stays identifiable", async ({ page, context, isMobile }) => {
  const cohortCode = randomTestCohortCode();
  await loginAs(context, { email: `e2e-ui-admin-${randomUUID()}@ubu.ac.th`, isGroupAdmin: true, cohortCode });
  await page.goto(`/admin/${cohortCode}/settings`);
  const nav = page.getByRole("navigation", { name: "เมนูรุ่น" });
  if (isMobile) {
    const trigger = nav.getByRole("button", { name: /^ตั้งค่ารุ่น$/ });
    await expect(async () => {
      await trigger.click();
      await expect(page.getByRole("menu")).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(page.getByRole("menuitem")).toHaveCount(8);
    await page.getByRole("menuitem", { name: "รายชื่อนักศึกษา" }).click();
  } else {
    await expect(nav.getByRole("link", { name: "ตั้งค่ารุ่น" })).toHaveAttribute("aria-current", "page");
    await nav.getByRole("link", { name: "รายชื่อนักศึกษา" }).click();
  }
  await expect(page).toHaveURL(new RegExp(`/admin/${cohortCode}/students$`));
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
  const trendChart = page.locator("[data-member-balance-chart]");
  const balancePanel = trendChart.getByRole("tabpanel").first();
  await balancePanel.focus();
  await expect(balancePanel).toBeFocused();
  expect(await trendChart.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe("none");
  await page.getByRole("link", { name: "KebNgein", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("cohort switcher fits a 390px phone viewport and restores focus after Escape", async ({ page, context }) => {
  const cohortCode = randomTestCohortCode();
  await loginAs(context, { email: `e2e-ui-switcher-${randomUUID()}@ubu.ac.th`, isSuperAdmin: true, cohortCode });
  await page.setViewportSize({ width: 390, height: 420 });
  await page.goto(`/admin/${cohortCode}/students`);
  const trigger = page.getByRole("button", { name: new RegExp(`^รุ่น ${cohortCode}`) });
  await expect(async () => {
    await trigger.click();
    await expect(page.getByRole("menu")).toBeVisible({ timeout: 1000 });
  }).toPass();
  const menu = page.getByRole("menu");
  const box = await menu.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(420);
  await expect(menu.getByRole("menuitem", { name: "ทุกรุ่น" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeVisible();
  await expect(trigger).toBeFocused();
});

test("empty payment results explain the next step and reset the visible filters", async ({ page, context }) => {
  const cohortCode = randomTestCohortCode();
  await loginAs(context, { email: `e2e-ui-empty-${randomUUID()}@ubu.ac.th`, isSuperAdmin: true, cohortCode });
  const query = `no-match-${randomUUID()}`;
  await page.goto(`/admin/${cohortCode}/payments?q=${query}`);
  await expect(page.getByLabel("ชื่อ / รหัสนักศึกษา")).toHaveValue(query);
  await expect(page.getByText("ไม่พบรายการ", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "ล้างตัวกรอง" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/${cohortCode}/payments\\?status=all$`));
  const filterToggle = page.getByRole("button", { name: /^ตัวกรอง/ });
  if (await filterToggle.isVisible()) {
    await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
    await filterToggle.click();
  }
  await expect(page.getByLabel("ชื่อ / รหัสนักศึกษา")).toHaveValue("");
});
