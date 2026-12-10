import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { APP_SETTINGS_ID, AppSettingsModel, CollectionModel } from "@/lib/db/models";
import { paymentDestinationUi as copy } from "@/i18n/messages/th/admin/payment-destination";
import { createActiveLinkedMember } from "./helpers/billing";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup, seedTestReceivingAccount } from "./helpers/db";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord } from "./helpers/student-record";

registerTestCohortReservationCleanup();

const originalId = "0812345678";
const updatedId = "0899999876";
const settingsPath = "/api/admin/system/settings/payment-channels";

async function capturePaymentScreen(page: Page, path: string, fullPage: boolean) {
  await page.evaluate(async (resetScroll) => {
    await document.fonts.ready;
    if (resetScroll) window.scrollTo({ top: 0, behavior: "instant" });
  }, fullPage);
  await page.screenshot({
    path,
    fullPage,
    animations: "disabled",
    caret: "hide",
    scale: "css",
    style: "nextjs-portal { display: none !important }",
  });
}

async function makeBillableCohort() {
  const cohort = await createRandomTestCohort();
  const studentId = randomTestStudentId(cohort.cohortCode);
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: "สมาชิกทดสอบบัญชีรับเงิน" });
  await createActiveLinkedMember({
    studentRecordId,
    name: "สมาชิกทดสอบบัญชีรับเงิน",
    email: `e2e-destination-member-${randomUUID()}@ubu.ac.th`,
  });
  return cohort;
}

test.beforeEach(async () => {
  await connectE2eDb();
  await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, { $unset: { paymentChannels: 1 } });
});

test.afterEach(async () => {
  await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, { $unset: { paymentChannels: 1 } });
});

test("system settings and urgent preview confirm one masked receiving account", async ({ page, context }, testInfo) => {
  test.setTimeout(90_000);
  const cohort = await makeBillableCohort();
  const restore = await seedTestReceivingAccount(cohort.cohortCode);
  const title = `ค่ากิจกรรมปฐมนิเทศ · ${randomUUID().slice(0, 6)}`;
  try {
    await loginAs(context, { email: `e2e-destination-admin-${randomUUID()}@ubu.ac.th`, name: "E2E Admin", isSuperAdmin: true, status: "active" });
    await page.goto("/admin/system/settings#payment-channels");
    const settings = page.getByRole("region", { name: copy.system });
    await settings.getByRole("switch", { name: copy.enablePromptPay }).click();
    await settings.getByLabel(copy.promptPayId).fill(originalId);
    await settings.getByLabel(copy.promptPayRecipient).fill("บัญชีกลางทดสอบ");
    await settings.getByRole("button", { name: copy.edit }).click();
    const settingsDialog = page.getByRole("alertdialog", { name: copy.confirm });
    await expect(settingsDialog).toContainText("••••5678");
    await expect(settingsDialog).not.toContainText(originalId);
    await settingsDialog.getByRole("button", { name: copy.save }).click();
    await expect(settings.getByRole("status")).toHaveText(copy.saved, { timeout: 15_000 });

    await page.goto(`/admin/${cohort.cohortCode}/collections/new`);
    await page.getByLabel("หัวข้อรายการ").fill(title);
    await page.getByLabel("เหตุผล").fill("ทดสอบเลือกบัญชีกลางตอนสร้างบิล");
    await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("100");
    await expect(page.getByRole("radio", { name: new RegExp(copy.cohort) })).toBeChecked();
    await page.getByRole("radio", { name: new RegExp(copy.system) }).check();
    for (const logo of ["/payment-logos/promptpay.png", "/bank-logos/kbank.webp"]) {
      const image = page.locator(`label img[src="${logo}"]`);
      await expect(image).toBeVisible();
      await expect(image).toHaveJSProperty("complete", true);
      expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
    await capturePaymentScreen(page, testInfo.outputPath("urgent-form.png"), true);
    const confirm = page.getByRole("alertdialog");
    const previewButton = page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" });
    await previewButton.click();
    await expect(confirm).toContainText("บัญชีกลางทดสอบ");
    await expect(confirm).not.toContainText(originalId);
    await expect(confirm.locator('img[src="/payment-logos/promptpay.png"]')).toBeVisible();
    // The dialog and its backdrop are fixed to the viewport.
    await capturePaymentScreen(page, testInfo.outputPath("urgent-preview.png"), false);

    const changed = await context.request.patch(settingsPath, {
      data: { settingsRevision: 1, promptPayId: updatedId },
    });
    expect(changed.ok()).toBeTruthy();
    await confirm.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();
    await expect(confirm).toBeHidden();
    expect(await CollectionModel.countDocuments({ title })).toBe(0);

    await previewButton.click();
    await expect(confirm).toContainText("••••9876");
    await confirm.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();
    await expect(page.getByRole("heading", { name: title })).toBeVisible({ timeout: 30_000 });
    const collection = await CollectionModel.findOne({ title, groupId: cohort.groupId }).lean();
    expect(collection?.paymentDestination?.promptPayId).toBe(updatedId);
  } finally {
    await restore();
  }
});

test("batch shows and blocks an unavailable destination before using the same central account for both cohorts", async ({ page, context }, testInfo) => {
  test.setTimeout(90_000);
  const [first, second] = [await makeBillableCohort(), await makeBillableCohort()];
  const restore = await seedTestReceivingAccount(first.cohortCode);
  const title = `ค่ากิจกรรมกีฬาสี · ${randomUUID().slice(0, 6)}`;
  try {
    await loginAs(context, { email: `e2e-batch-destination-${randomUUID()}@ubu.ac.th`, name: "E2E Admin", isSuperAdmin: true, status: "active" });
    expect((await context.request.patch(settingsPath, {
      data: {
        settingsRevision: 0, promptPayEnabled: true, promptPayId: originalId,
        promptPayRecipientName: "บัญชีกลางทดสอบ",
      },
    })).ok()).toBeTruthy();
    await page.goto("/admin/system/batches/new");
    await page.getByLabel("หัวข้อรายการ").fill(title);
    await page.getByLabel("เหตุผล").fill("ทดสอบเลือกบัญชีเดียวต่อชุด");
    await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("100");
    for (const cohort of [first, second]) {
      await page.getByRole("checkbox", { name: new RegExp(`รุ่น ${cohort.cohortCode}`) }).check();
    }
    const previewButton = page.getByRole("button", { name: "ตรวจสอบและไปขั้นยืนยัน" });
    const confirmButton = page.getByRole("button", { name: "ยืนยันสร้างรายการข้ามรุ่น" });
    await expect(page.getByRole("radio", { name: copy.batchCohort })).toBeChecked();
    await previewButton.click();
    await expect(page.getByText(copy.unreadyBatch)).toBeVisible();
    await expect(confirmButton).toBeDisabled();
    await page.getByRole("button", { name: "กลับไปแก้ข้อมูล" }).click();

    await page.getByRole("radio", { name: copy.system }).check();
    await capturePaymentScreen(page, testInfo.outputPath("batch-form.png"), true);
    await previewButton.click();
    await expect(confirmButton).toBeEnabled();
    const preview = page.getByRole("region", { name: "ตรวจสอบก่อนยืนยัน" });
    await expect(preview.getByText("••••5678", { exact: false }).filter({ visible: true }).first()).toBeVisible();
    await expect(preview).not.toContainText(originalId);
    await capturePaymentScreen(page, testInfo.outputPath("batch-preview.png"), true);

    await confirmButton.click();
    await expect(page.getByText("สร้างรายการข้ามรุ่นเรียบร้อยแล้ว")).toBeVisible({ timeout: 30_000 });
    const locations = await CollectionModel.find({ title }).select("groupId paymentDestination").lean();
    expect(locations.map((collection) => String(collection.groupId)).sort()).toEqual([first.groupId, second.groupId].sort());
    expect(locations.map((collection) => collection.paymentDestination?.promptPayId)).toEqual([originalId, originalId]);
  } finally {
    await restore();
  }
});
