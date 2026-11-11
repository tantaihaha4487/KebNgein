import { randomUUID } from "node:crypto";
import { test, expect, type Locator } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { connectE2eDb, randomTestCohortCode } from "./helpers/db";
import { deleteReceiptFile } from "@/lib/storage/gridfs";
import { TreasuryEntryModel } from "@/lib/db/models";

/** A tiny valid PNG. The receipt endpoint validates image magic bytes. */
const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function setSwitch(switchControl: Locator, checked: boolean): Promise<void> {
  if ((await switchControl.getAttribute("aria-checked")) !== String(checked)) {
    await switchControl.click();
  }
  await expect(switchControl).toHaveAttribute("aria-checked", String(checked));
}

async function deleteTreasuryFixture(title: string): Promise<void> {
  await connectE2eDb();
  const entries = await TreasuryEntryModel.find({ title }, { receiptFileId: 1 }).lean();
  for (const entry of entries) {
    if (entry.receiptFileId) {
      try {
        await deleteReceiptFile(entry.receiptFileId);
      } catch {
        // The database row is the fixture boundary; a missing blob is already harmless.
      }
    }
  }
  await TreasuryEntryModel.deleteMany({ title });
}

test.describe("cohort admin settings and treasury controls", () => {
  test("cohort admin validates scheduled notices and persists all uncovered settings controls", async ({
    page,
    context,
  }) => {
    const cohortCode = randomTestCohortCode();
    const email = `e2e-settings-controls-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, {
      email,
      name: "E2E Settings Controls",
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });

    await page.goto(`/admin/${cohortCode}/settings`);
    const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
    const cycleSwitch = page.getByRole("switch", { name: "ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที" });
    const slipSwitch = page.getByRole("switch", { name: "แจ้งเตือนแอดมินเมื่อมีการส่งสลิป" });
    const includeAdminsSwitch = page.getByRole("switch", { name: "รวมแอดมินในรายการเก็บเงิน" });
    const dueBehavior = page.getByLabel("วันครบกำหนดเริ่มต้นของรายการด่วน");
    const openingBalance = page.getByLabel("ยอดยกมา (฿)");

    // The default can hide the schedule field. Turn scheduling on first so its original value
    // can be captured before exercising the validation branch.
    const originalCycle = (await cycleSwitch.getAttribute("aria-checked")) === "true";
    const originalSlip = (await slipSwitch.getAttribute("aria-checked")) === "true";
    const originalIncludeAdmins = (await includeAdminsSwitch.getAttribute("aria-checked")) === "true";
    const originalDueBehavior = await dueBehavior.inputValue();
    const originalOpeningBalance = await openingBalance.inputValue();
    if (originalCycle) await cycleSwitch.click();
    const cycleTime = page.locator("#defaultCycleSendTime");
    await expect(cycleTime).toBeVisible();
    const originalCycleTime = await cycleTime.inputValue();

    try {
      await cycleTime.fill("");
      await expect(page.getByText("กรุณาระบุเวลาในรูปแบบ HH:MM", { exact: true })).toBeVisible();
      await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toBeDisabled();

      await cycleTime.fill("06:30");
      await expect(page.getByText(/อีเมลจะรอส่งเวลา 06:30 น\./)).toBeVisible();
      await dueBehavior.selectOption("tomorrow");
      await setSwitch(slipSwitch, true);
      await setSwitch(includeAdminsSwitch, true);

      await openingBalance.fill("123.456");
      await expect(page.getByText("ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง", { exact: true })).toBeVisible();
      await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toBeDisabled();

      await openingBalance.fill("123.45");
      await expect(page.getByText("ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง", { exact: true })).toHaveCount(0);
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");

      await page.reload();
      await expect(cycleSwitch).toHaveAttribute("aria-checked", "false");
      await expect(cycleTime).toBeVisible();
      await expect(cycleTime).toHaveValue("06:30");
      await expect(page.getByLabel("วันครบกำหนดเริ่มต้นของรายการด่วน")).toHaveValue("tomorrow");
      await expect(page.getByRole("switch", { name: "แจ้งเตือนแอดมินเมื่อมีการส่งสลิป" })).toHaveAttribute("aria-checked", "true");
      await expect(page.getByRole("switch", { name: "รวมแอดมินในรายการเก็บเงิน" })).toHaveAttribute("aria-checked", "true");
      await expect(page.getByLabel("ยอดยกมา (฿)")).toHaveValue("123.45");

      await cycleSwitch.click();
      await expect(cycleSwitch).toHaveAttribute("aria-checked", "true");
      await expect(page.getByText("อีเมลจะถูกส่งทันทีที่ระบบสร้างรายการ (ตรวจคิวทุก 5 นาที)", { exact: true })).toBeVisible();
      await expect(cycleTime).toHaveCount(0);

      await cycleSwitch.click();
      await expect(cycleSwitch).toHaveAttribute("aria-checked", "false");
      await expect(cycleTime).toBeVisible();
      await expect(cycleTime).toHaveValue("06:30");
    } finally {
      // Restore every value touched by this test through the same user-facing form.
      const restoredCycleSwitch = page.getByRole("switch", { name: "ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที" });
      await setSwitch(restoredCycleSwitch, false);
      await page.locator("#defaultCycleSendTime").fill(originalCycleTime);
      await page.getByLabel("วันครบกำหนดเริ่มต้นของรายการด่วน").selectOption(originalDueBehavior);
      await setSwitch(page.getByRole("switch", { name: "แจ้งเตือนแอดมินเมื่อมีการส่งสลิป" }), originalSlip);
      await setSwitch(page.getByRole("switch", { name: "รวมแอดมินในรายการเก็บเงิน" }), originalIncludeAdmins);
      await page.getByLabel("ยอดยกมา (฿)").fill(originalOpeningBalance);
      await setSwitch(restoredCycleSwitch, originalCycle);

      const restoreButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });
      if (await restoreButton.isVisible()) {
        await restoreButton.click();
        await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      }
    }
  });

  test("cohort admin can clear and reselect a receipt on an income entry, then reopen it", async ({
    page,
    context,
  }) => {
    const cohortCode = randomTestCohortCode();
    const title = `รายรับทดสอบ ${randomUUID().slice(0, 8)}`;
    await loginAs(context, {
      email: `e2e-treasury-controls-${randomUUID()}@ubu.ac.th`,
      name: "E2E Treasury Controls",
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });

    try {
      await page.goto(`/admin/${cohortCode}/balance`);
      await page.getByRole("button", { name: "เพิ่มรายรับ" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("ชื่อรายการ").fill(title);
      await dialog.getByLabel("จำนวนเงิน (฿)").fill("42.50");
      const receiptInput = dialog.getByLabel("ใบเสร็จ (ถ้ามี)");
      await receiptInput.setInputFiles({ name: "income-receipt.png", mimeType: "image/png", buffer: PNG_BYTES });
      await expect(dialog.getByText("income-receipt.png", { exact: true })).toBeVisible();

      await dialog.getByRole("button", { name: "ลบใบเสร็จ" }).click();
      await expect(dialog.getByText("income-receipt.png", { exact: true })).toHaveCount(0);
      await receiptInput.setInputFiles({ name: "income-receipt-final.png", mimeType: "image/png", buffer: PNG_BYTES });
      await expect(dialog.getByText("income-receipt-final.png", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "เพิ่มรายรับ" }).click();
      await expect(dialog).toBeHidden();

      const row = page.locator('[data-testid="treasury-entry"]:visible').filter({ hasText: title });
      await expect(row).toBeVisible();
      await expect(row).toContainText("รายรับ");
      await expect(row).toContainText("+฿42.50");
      const receiptLink = row.getByRole("link", { name: "ดูใบเสร็จ" });
      await expect(receiptLink).toHaveAttribute("target", "_blank");
      const receiptUrl = await receiptLink.getAttribute("href");
      expect(receiptUrl).toMatch(/^\/api\/treasury\/entries\/.+\/receipt$/);
      const receipt = await context.request.get(receiptUrl!);
      expect(receipt.status()).toBe(200);
      expect(receipt.headers()["content-type"]).toContain("image/png");

      await page.reload();
      await expect(page.locator('[data-testid="treasury-entry"]:visible').filter({ hasText: title })).toBeVisible();
    } finally {
      await deleteTreasuryFixture(title);
    }
  });
});
