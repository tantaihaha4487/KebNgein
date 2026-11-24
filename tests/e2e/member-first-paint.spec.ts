import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { CohortGroupModel, TreasuryEntryModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

test("member links and financial charts work before client scripts run at phone, tablet and desktop widths", async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ baseURL });
  // Allow inline streaming-response scripts to reveal the server-rendered page,
  // while blocking client bundles so React hydration cannot mask first-paint bugs.
  await context.route("**/*", (route) => route.request().resourceType() === "script"
    ? route.abort() : route.continue());
  const cohort = await createRandomTestCohort();
  const email = `first-paint-${randomUUID()}@ubu.ac.th`;
  const entryIds = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
  try {
    const userId = await loginAs(context, { email, cohortCode: cohort.cohortCode, status: "active" });
    await TreasuryEntryModel.create([
      { _id: entryIds[0], groupId: cohort.groupId, createdBy: userId,
        entryType: "income", title: "รายรับทดสอบกราฟ", amountSatang: 1198000, occurredOn: new Date() },
      { _id: entryIds[1], groupId: cohort.groupId, createdBy: userId,
        entryType: "expense", title: "รายจ่ายทดสอบ", amountSatang: 1000, occurredOn: new Date() },
      { _id: entryIds[2], groupId: cohort.groupId, createdBy: userId,
        entryType: "income", title: "รายการยกเลิกทดสอบ", amountSatang: 1000, status: "voided", occurredOn: new Date() },
    ]);
    const page = await context.newPage();
    await page.goto("/balance");
    for (const width of [390, 491, 820, 1119, 1440]) {
      await page.setViewportSize({ width, height: 879 });
      const nav = page.getByRole("navigation", { name: "เมนูสมาชิก" });
      await expect(nav.getByRole("link", { name: "รายการของฉัน", exact: true })).toBeVisible();
      await expect(nav.getByRole("button")).toHaveCount(0);
      await expect(page.locator('svg[data-chart-static]')).toHaveCount(2);
      await expect(page.locator('svg[data-chart-static]').first()).toBeVisible();
      expect(await page.locator('svg[data-chart-static] path, svg[data-chart-static] circle').count()).toBeGreaterThan(0);
      const layout = await page.evaluate(() => {
        const charts = [...document.querySelectorAll('[data-slot="chart"]')];
        const cards = charts.map((chart) => chart.closest('[data-slot="card"]')!.getBoundingClientRect());
        return { overflow: document.documentElement.scrollWidth - innerWidth,
          contained: charts.every((chart, i) => {
            const bounds = chart.getBoundingClientRect();
            return bounds.left >= cards[i].left && bounds.right <= cards[i].right + 1 && bounds.bottom <= cards[i].bottom + 1;
          }),
          sameRow: Math.abs(cards[0].top - cards[1].top) < 1,
          bottomDifference: Math.abs(cards[0].bottom - cards[1].bottom) };
      });
      expect(layout.overflow).toBeLessThanOrEqual(1);
      expect(layout.contained).toBe(true);
      if (layout.sameRow) expect(layout.bottomDifference).toBeLessThanOrEqual(1);
      const visibleRows = page.getByTestId("treasury-entry").filter({ visible: true });
      await expect(visibleRows).toHaveCount(3);
      const badgeSizes = await visibleRows
        .locator('[data-slot="badge"]').evaluateAll((badges) => badges.map((badge) => {
          const { width, height } = badge.getBoundingClientRect();
          return { width, height, fits: badge.scrollWidth <= badge.clientWidth };
        }));
      expect(badgeSizes).toHaveLength(3);
      expect(new Set(badgeSizes.map(({ width }) => width)).size).toBe(1);
      expect(new Set(badgeSizes.map(({ height }) => height)).size).toBe(1);
      expect(badgeSizes.every(({ fits }) => fits)).toBe(true);
    }
    await page.setViewportSize({ width: 491, height: 879 });
    const nav = page.getByRole("navigation", { name: "เมนูสมาชิก" });
    await nav.getByRole("link", { name: "รายการของฉัน", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await nav.getByRole("link", { name: "เงินกองกลาง", exact: true }).click();
    await expect(page).toHaveURL(/\/balance$/);
    await expect(page.locator('svg[data-chart-static]')).toHaveCount(2);
  } finally {
    await context.close();
    await TreasuryEntryModel.deleteMany({ _id: { $in: entryIds } });
    await deleteMockUser(email);
    await CohortGroupModel.deleteOne({ _id: cohort.groupId });
  }
});
