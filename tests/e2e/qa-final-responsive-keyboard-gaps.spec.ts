import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { CohortGroupModel } from "@/lib/db/models";
import { deleteMockUser } from "./helpers/billing";
import {
  createRandomTestCohort,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    return document.documentElement.scrollWidth <= viewportWidth + 1
      && document.body.scrollWidth <= viewportWidth + 1;
  })).toBe(true);
}

async function exerciseSkipLink(page: Page): Promise<void> {
  const skipLink = page.getByRole("link", { name: "ไปยังเนื้อหา", exact: true });
  await skipLink.focus();
  await expect(skipLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main-content")).toBeFocused();
}

async function exerciseTabletMenu(page: Page, navigationName: "เมนูรุ่น" | "เมนูระบบ" | "เมนูสมาชิก"): Promise<void> {
  const navigation = page.getByRole("navigation", { name: navigationName });
  const trigger = navigation.getByRole("button");
  await expect(trigger).toBeVisible();

  const triggerBox = await trigger.boundingBox();
  expect(triggerBox).not.toBeNull();
  expect(triggerBox!.height).toBeGreaterThanOrEqual(44);
  expect(triggerBox!.width).toBeGreaterThanOrEqual(44);

  await trigger.focus();
  await expect(trigger).toBeFocused();
  await page.keyboard.press("Enter");

  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeVisible();
  const menuBox = await menu.boundingBox();
  expect(menuBox).not.toBeNull();
  const viewportWidth = page.viewportSize()?.width ?? 820;
  expect(menuBox!.x).toBeGreaterThanOrEqual(0);
  expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(viewportWidth + 1);

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
}

test.describe("QA: final responsive and keyboard gaps", () => {
  test("admin shells keep skip-link and menu focus usable at the 820px tablet width", async ({ page, context }) => {
    test.setTimeout(90_000);
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-final-responsive-admin-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E Tablet Admin",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await page.setViewportSize({ width: 820, height: 1180 });

      for (const route of [
        { path: `/admin/${cohort.cohortCode}/settings`, heading: "ตั้งค่ารุ่น", navigation: "เมนูรุ่น" as const },
        { path: "/admin/system/settings", heading: "ตั้งค่าระบบ", navigation: "เมนูระบบ" as const },
      ]) {
        await page.goto(route.path);
        await expect(page.getByRole("heading", { name: route.heading, level: 1 })).toBeVisible();
        await page.waitForLoadState("networkidle");
        await expectNoHorizontalOverflow(page);
        await exerciseSkipLink(page);
        await exerciseTabletMenu(page, route.navigation);
        await expectNoHorizontalOverflow(page);
      }
    } finally {
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: cohort.groupId });
    }
  });

  test("member shell keeps navigation, skip link, and shared-fund content operable at the 820px tablet width", async ({ page, context }) => {
    test.setTimeout(90_000);
    const cohort = await createRandomTestCohort();
    const memberEmail = `e2e-final-responsive-member-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email: memberEmail,
        name: "E2E Tablet Member",
        cohortCode: cohort.cohortCode,
        groupId: cohort.groupId,
        status: "active",
      });
      await page.setViewportSize({ width: 820, height: 1180 });
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectNoHorizontalOverflow(page);
      await exerciseSkipLink(page);

      const navigation = page.getByRole("navigation", { name: "เมนูสมาชิก" });
      const fundLink = navigation.getByRole("link", { name: "เงินกองกลาง", exact: true });
      await expect(navigation.getByRole("button")).toHaveCount(0);
      await fundLink.focus();
      await page.keyboard.press("Enter");

      await expect(page).toHaveURL(/\/balance\/?$/);
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expect(page.getByRole("navigation", { name: "เมนูสมาชิก" }).getByRole("link", { name: "รายการของฉัน", exact: true })).toBeVisible();
    } finally {
      await deleteMockUser(memberEmail);
      await CohortGroupModel.deleteOne({ _id: cohort.groupId });
    }
  });
});
