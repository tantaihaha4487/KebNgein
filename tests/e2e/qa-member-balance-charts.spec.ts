import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test, type Locator } from "@playwright/test";
import { TreasuryEntryModel } from "@/lib/db/models";
import { createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

async function expectPositiveChartDimensions(panel: Locator) {
  const chart = panel.locator('[data-slot="chart"]');
  await expect(chart).toBeVisible();
  await expect(chart.locator("svg.recharts-surface")).toBeVisible();
  await expect(async () => {
    const box = await chart.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(0);
    expect(box?.height ?? 0).toBeGreaterThan(0);
  }).toPass({ timeout: 5_000 });
}

test("member balance trend tabs expose keyboard panels, data tables, and usable chart dimensions", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  const { cohortCode, groupId } = await createRandomTestCohort();
  const email = `qa-member-balance-charts-${randomUUID()}@ubu.ac.th`;
  const entryIds: mongoose.Types.ObjectId[] = [];
  const incomeTitle = `QA chart income ${randomUUID()}`;
  const expenseTitle = `QA chart expense ${randomUUID()}`;

  try {
    const userId = await loginAs(context, {
      email,
      name: "QA Balance Chart Member",
      cohortCode,
      status: "active",
    });
    const createdBy = new mongoose.Types.ObjectId(userId);
    const occurredOn = new Date();
    const entries = await TreasuryEntryModel.create([
      {
        groupId: new mongoose.Types.ObjectId(groupId),
        entryType: "income",
        title: incomeTitle,
        amountSatang: 12_345,
        occurredOn,
        status: "active",
        createdBy,
      },
      {
        groupId: new mongoose.Types.ObjectId(groupId),
        entryType: "expense",
        title: expenseTitle,
        amountSatang: 6_789,
        occurredOn,
        status: "active",
        createdBy,
      },
    ]);
    entryIds.push(...entries.map((entry) => entry._id));

    await page.goto("/balance", { waitUntil: "commit" });
    // The page markup is available at commit, but the Base UI tab keyboard
    // handlers are attached during hydration. Wait until the page's scripts
    // finish loading before exercising real keyboard navigation.
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();

    const trendChart = page.locator("[data-member-balance-chart]");
    const tabs = trendChart.getByRole("tab");
    await expect(tabs).toHaveCount(2);
    const balanceTab = tabs.filter({ hasText: "ยอดคงเหลือ" });
    const flowsTab = tabs.filter({ hasText: "รายรับใหม่-รายจ่าย" });
    await expect(balanceTab).toHaveAttribute("aria-selected", "true");

    const chartTable = trendChart.locator("table");
    await expect(chartTable).toHaveCount(1);
    await expect(chartTable.locator("caption")).toHaveText(
      "ยอดเงินกองกลางแยกตามเดือน (ยอดคงเหลือรวมยอดยกมา; รายรับใหม่)",
    );
    await expect(chartTable.locator("thead th")).toHaveText(["เดือน", "ยอดคงเหลือ", "รายรับใหม่", "รายจ่าย"]);
    await expect(chartTable.locator("tbody tr")).toHaveCount(12);
    await expect(chartTable).toContainText("฿123.45");
    await expect(chartTable).toContainText("฿67.89");

    let activePanel = trendChart.getByRole("tabpanel").first();
    await expect(activePanel).toBeVisible();
    await expect(activePanel.getByRole("img")).toHaveAttribute("aria-label", /^ยอดคงเหลือ \d+ เดือน ยอดล่าสุด/);
    await expectPositiveChartDimensions(activePanel);

    await balanceTab.focus();
    await page.keyboard.press("ArrowRight");
    await expect(flowsTab).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(flowsTab).toHaveAttribute("aria-selected", "true");
    await expect(balanceTab).toHaveAttribute("aria-selected", "false");

    activePanel = trendChart.getByRole("tabpanel").first();
    await expect(activePanel).toBeVisible();
    await expect(activePanel.getByRole("img")).toHaveAttribute("aria-label", /^รายรับใหม่และรายจ่าย \d+ เดือน$/);
    await expectPositiveChartDimensions(activePanel);
    await expect(chartTable).toContainText("฿123.45");
    await expect(chartTable).toContainText("฿67.89");

    await flowsTab.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(balanceTab).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(balanceTab).toHaveAttribute("aria-selected", "true");
    await expect(flowsTab).toHaveAttribute("aria-selected", "false");
    activePanel = trendChart.getByRole("tabpanel").first();
    await expect(activePanel.getByRole("img")).toHaveAttribute("aria-label", /^ยอดคงเหลือ \d+ เดือน ยอดล่าสุด/);
    await expectPositiveChartDimensions(activePanel);

    await page.getByRole("navigation", { name: "เมนูสมาชิก" }).getByRole("link", { name: "รายการของฉัน", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();
  } finally {
    if (entryIds.length > 0) {
      await TreasuryEntryModel.deleteMany({ _id: { $in: entryIds } });
    }
    await deleteMockUser(email);
  }
});
