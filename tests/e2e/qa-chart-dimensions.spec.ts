import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { CollectionModel, PaymentModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

test("collapsed mobile dashboard charts do not initialize with zero dimensions", async ({ page, context }, testInfo) => {
  test.setTimeout(60_000);
  const { cohortCode, groupId } = await createRandomTestCohort();
  const email = `qa-chart-dimensions-${randomUUID()}@ubu.ac.th`;
  const groupObjectId = new mongoose.Types.ObjectId(groupId);
  const userId = new mongoose.Types.ObjectId();
  const studentRecordId = new mongoose.Types.ObjectId();
  const collectionId = new mongoose.Types.ObjectId();
  const paymentId = new mongoose.Types.ObjectId();
  const collectionTitle = `QA chart dimensions ${randomUUID()}`;
  const chartWarnings: string[] = [];

  await CollectionModel.create({
    _id: collectionId,
    groupId: groupObjectId,
    type: "urgent",
    title: collectionTitle,
    amountPerMemberSatang: 12500,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    status: "active",
    memberSnapshot: [{
      userId,
      studentRecordId,
      studentId: `${cohortCode}123456789`,
      name: "QA Chart Member",
    }],
  });
  await PaymentModel.create({
    _id: paymentId,
    groupId: groupObjectId,
    collectionId,
    userId,
    studentRecordId,
    originalAmountSatang: 12500,
    netAmountDueSatang: 12500,
    status: "unpaid",
  });

  page.on("console", (message) => {
    if (message.type() === "warning" && message.text().includes("width(0) and height(0) of chart")) {
      chartWarnings.push(message.text());
    }
  });

  try {
    await loginAs(context, {
      email,
      name: "QA Chart Admin",
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });
    await page.goto(`/admin/${cohortCode}`, { waitUntil: "commit" });
    await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible();

    const chartSection = page.locator("#admin-dashboard-charts");
    const chartHeading = chartSection.getByRole("heading", { name: "อัตราการชำระ" });
    const toggle = page.getByRole("button", { name: /กราฟและตารางข้อมูล/ });
    const isMobile = testInfo.project.name === "mobile-chromium";
    const evidenceDir = path.resolve(process.cwd(), "artifacts/qa-e2e-20261023");
    mkdirSync(evidenceDir, { recursive: true });

    if (isMobile) {
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await expect(chartSection).toHaveClass(/hidden/);
      await expect(chartHeading).toHaveCount(0);
      await page.screenshot({
        path: path.join(evidenceDir, `chart-dimensions-${testInfo.project.name}-collapsed.png`),
        fullPage: false,
      });
      await page.waitForTimeout(500);
      expect(chartWarnings, chartWarnings.join("\n")).toEqual([]);
      await toggle.click();
    }

    await expect(chartHeading).toBeVisible();
    await expect(chartSection.locator('[data-slot="chart"] svg.recharts-surface')).toBeVisible();
    await expect.poll(() => chartWarnings.length, chartWarnings.join("\n")).toBe(0);
    const dimensions = await chartSection.locator('[data-slot="chart"]').evaluateAll((elements) =>
      elements.map((element) => {
        const { width, height } = element.getBoundingClientRect();
        return { width, height };
      }),
    );
    expect(dimensions.length).toBeGreaterThan(0);
    expect(dimensions.every(({ width, height }) => width > 0 && height > 0)).toBe(true);

    await page.screenshot({
      path: path.join(evidenceDir, `chart-dimensions-${testInfo.project.name}.png`),
      fullPage: false,
    });
  } finally {
    await PaymentModel.deleteOne({ _id: paymentId });
    await CollectionModel.deleteOne({ _id: collectionId });
    await deleteMockUser(email);
  }
});
