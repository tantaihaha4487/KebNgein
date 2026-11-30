import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { AuditLogModel, CohortGroupModel } from "@/lib/db/models";
import { deleteMockUser } from "./helpers/billing";
import {
  connectE2eDb,
  createRandomTestCohort,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const saveRegionName = "การบันทึกการตั้งค่ารุ่น";

async function setSwitch(control: Locator, checked: boolean): Promise<void> {
  if ((await control.getAttribute("aria-checked")) !== String(checked)) {
    await control.click();
  }
  await expect(control).toHaveAttribute("aria-checked", String(checked));
}

async function cleanupSettingsFixture(groupId: string, email: string, adminId: string | null): Promise<void> {
  await connectE2eDb();
  const groupObjectId = new mongoose.Types.ObjectId(groupId);
  if (adminId) {
    await AuditLogModel.deleteMany({ actorUserId: new mongoose.Types.ObjectId(adminId) });
  }
  await deleteMockUser(email);
  await AuditLogModel.deleteMany({ groupId: groupObjectId });
  await CohortGroupModel.deleteOne({ _id: groupObjectId });
}

async function openSettings(page: Page, cohortCode: string): Promise<void> {
  await page.goto(`/admin/${cohortCode}/settings`);
  await expect(page.getByRole("heading", { name: "ตั้งค่ารุ่น", level: 1 })).toBeVisible();
}

test.describe("cohort settings reset and validation", () => {
  test("preserves individual draft edits after a concurrent settings save", async ({ page, context }) => {
    const fixture = await createRandomTestCohort();
    const email = `qa-cohort-settings-conflict-${randomUUID()}@ubu.ac.th`;
    const otherTab = await context.newPage();
    let adminId: string | null = null;

    try {
      adminId = await loginAs(context, {
        email,
        name: "QA Cohort Settings Conflict",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        groupId: fixture.groupId,
        status: "active",
      });
      await CohortGroupModel.updateOne({ _id: fixture.groupId }, {
        $set: {
          "settings.bankTransferEnabled": true,
          "settings.bankName": "ธนาคารกสิกรไทย (KBANK)",
          "settings.bankAccountNumber": "1234567890",
          "settings.bankAccountName": "บัญชีเดิม",
        },
      });
      await openSettings(page, fixture.cohortCode);
      await openSettings(otherTab, fixture.cohortCode);

      const accountNumber = page.getByLabel("เลขบัญชีธนาคาร");
      const draftName = otherTab.getByLabel("ชื่อบัญชีธนาคาร");
      const draftAccountNumber = otherTab.getByLabel("เลขบัญชีธนาคาร");
      const alertDialog = (tab: Page) => tab.getByRole("alertdialog");
      const saveButton = (tab: Page) => tab.getByRole("region", { name: saveRegionName })
        .getByRole("button", { name: "บันทึกการตั้งค่า" });
      const responseFor = (tab: Page) => tab.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/${fixture.cohortCode}/settings`) && response.request().method() === "POST",
      );

      await expect(page.getByRole("combobox", { name: /^ธนาคาร ธนาคารกสิกรไทย/ })).toBeVisible();
      await draftAccountNumber.fill("1234O567890");
      await expect(draftAccountNumber).toHaveAttribute("aria-invalid", "true");
      await expect(draftAccountNumber).toHaveAccessibleDescription(/ตัวเลข/);
      await expect(saveButton(otherTab)).toBeDisabled();
      await draftAccountNumber.fill("1234567890");
      await draftName.fill("");
      await expect(draftName).toHaveAccessibleDescription(/กรุณาระบุชื่อบัญชี/);
      await draftName.fill("ชื่อบัญชีที่กำลังแก้");

      await accountNumber.fill("987-6-54321-0");
      const freshSubject = "หัวข้อที่แก้จากอีกแท็บ {collectionTitle}";
      await page.getByLabel("หัวข้ออีเมล").fill(freshSubject);
      await saveButton(page).click();
      const firstResponse = responseFor(page);
      await alertDialog(page).getByRole("button", { name: "ยืนยันบันทึก" }).click();
      const first = await firstResponse;
      expect(first.status()).toBe(200);
      expect(first.request().postDataJSON()).toEqual({
        settingsRevision: expect.any(Number),
        bankAccountNumber: "987-6-54321-0",
        emailTemplateSubject: freshSubject,
      });

      await saveButton(otherTab).click();
      const staleResponse = responseFor(otherTab);
      await alertDialog(otherTab).getByRole("button", { name: "ยืนยันบันทึก" }).click();
      expect((await staleResponse).status()).toBe(409);
      await expect(otherTab.getByText(/โหลดการตั้งค่าล่าสุดแล้ว ร่างของคุณยังอยู่/)).toBeVisible();
      await expect(draftName).toHaveValue("ชื่อบัญชีที่กำลังแก้");
      await expect(draftAccountNumber).toHaveValue("9876543210");
      await expect(otherTab.getByLabel("หัวข้ออีเมล")).toHaveValue(freshSubject);

      await saveButton(otherTab).click();
      await expect(alertDialog(otherTab)).toContainText("987•••3210");
      await alertDialog(otherTab).getByRole("button", { name: "ยกเลิก" }).click();
      await expect(draftName).toHaveValue("ชื่อบัญชีที่กำลังแก้");
      await expect(saveButton(otherTab)).toBeEnabled();

      await saveButton(otherTab).click();
      const retryResponse = responseFor(otherTab);
      await alertDialog(otherTab).getByRole("button", { name: "ยืนยันบันทึก" }).click();
      const retry = await retryResponse;
      expect(retry.status()).toBe(200);
      expect(retry.request().postDataJSON()).toEqual({
        settingsRevision: first.request().postDataJSON().settingsRevision + 1,
        bankAccountName: "ชื่อบัญชีที่กำลังแก้",
      });

      expect((await CohortGroupModel.findById(fixture.groupId).lean())?.settings).toMatchObject({
        bankAccountNumber: "9876543210",
        bankAccountName: "ชื่อบัญชีที่กำลังแก้",
        emailTemplateSubject: freshSubject,
      });
    } finally {
      await otherTab.close();
      await cleanupSettingsFixture(fixture.groupId, email, adminId);
    }
  });

  test("reset restores every saved cohort value and reload keeps the saved values", async ({ page, context }) => {
    const fixture = await createRandomTestCohort();
    const token = randomUUID().slice(0, 8);
    const email = `qa-cohort-settings-reset-${token}@ubu.ac.th`;
    let adminId: string | null = null;

    try {
      adminId = await loginAs(context, {
        email,
        name: "QA Cohort Settings Reset",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        groupId: fixture.groupId,
        status: "active",
      });
      await openSettings(page, fixture.cohortCode);

      const promptPaySwitch = page.getByRole("switch", { name: "เปิดรับโอนผ่านพร้อมเพย์ (PromptPay)" });
      await setSwitch(promptPaySwitch, true);
      const promptPay = page.locator("input#promptPayId");
      const recipient = page.getByLabel("ชื่อผู้รับเงิน (ไม่บังคับ)");
      const subject = page.getByLabel("หัวข้ออีเมล");
      const body = page.getByLabel("เนื้อหาอีเมล");
      const cycleSwitch = page.getByRole("switch", { name: "ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที" });
      const slipSwitch = page.getByRole("switch", { name: "แจ้งเตือนแอดมินเมื่อมีการส่งสลิป" });
      const includeAdminsSwitch = page.getByRole("switch", { name: "รวมแอดมินในรายการเก็บเงิน" });
      const cycleTime = page.locator("#defaultCycleSendTime");
      const dueBehavior = page.getByLabel("วันครบกำหนดเริ่มต้นของรายการด่วน");
      const openingBalance = page.getByLabel("ยอดยกมา (฿)");
      const saveRegion = page.getByRole("region", { name: saveRegionName });

      // Save a complete, non-default snapshot first. PromptPay is intentionally formatted
      // with dashes so the reset assertion also proves the saved normalized value is used.
      const savedSubject = `QA saved subject ${token} {collectionTitle}`;
      const savedBody = `QA saved body ${token} {memberName}\n{collectionTitle}`;
      await promptPay.fill("081-234-5678");
      await recipient.fill("  QA saved recipient  ");
      await subject.fill(savedSubject);
      await body.fill(savedBody);
      await setSwitch(cycleSwitch, false);
      await expect(cycleTime).toBeVisible();
      await cycleTime.fill("06:30");
      await dueBehavior.selectOption("tomorrow");
      await setSwitch(slipSwitch, true);
      await setSwitch(includeAdminsSwitch, false);
      await openingBalance.fill("12.34");

      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });
      const saveResponse = page.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/${fixture.cohortCode}/settings`) && response.request().method() === "POST",
      );
      await saveButton.click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation.getByRole("heading", { name: "ยืนยันการตั้งค่าพร้อมเพย์?" })).toBeVisible();
      await confirmation.getByRole("button", { name: "ยืนยันบันทึก" }).click();
      expect((await saveResponse).ok()).toBe(true);
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");

      const persistedSaved = await CohortGroupModel.findById(fixture.groupId, { settings: 1 }).lean();
      expect(persistedSaved?.settings).toMatchObject({
        promptPayEnabled: true,
        promptPayId: "0812345678",
        promptPayRecipientName: "QA saved recipient",
        emailTemplateSubject: savedSubject,
        emailTemplateBody: savedBody,
        sendCycleNoticesInstantly: false,
        defaultCycleSendTime: "06:30",
        defaultUrgentDueBehavior: "tomorrow",
        includeAdminsInCollections: false,
        adminSlipEmailsEnabled: true,
        treasuryOpeningBalanceSatang: 1234,
      });

      // Change every control, including an invalid body, then reset the in-memory draft.
      // The reset must restore savedValues rather than re-fetching or partially resetting.
      await promptPay.fill("1234567890123");
      await recipient.fill("QA draft recipient");
      await subject.fill(`QA draft subject ${token} {collectionTitle}`);
      await body.fill(`${savedBody}\n{qaDraftUnknown}`);
      await cycleTime.fill("23:59");
      await setSwitch(cycleSwitch, true);
      await dueBehavior.selectOption("today");
      await setSwitch(slipSwitch, false);
      await setSwitch(includeAdminsSwitch, true);
      await openingBalance.fill("987.65");
      await expect(page.getByText("ไม่รู้จักตัวแปร {qaDraftUnknown}", { exact: true })).toBeVisible();
      await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toBeDisabled();

      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();
      await expect(promptPay).toHaveValue("0812345678");
      await expect(recipient).toHaveValue("QA saved recipient");
      await expect(subject).toHaveValue(savedSubject);
      await expect(body).toHaveValue(savedBody);
      await expect(cycleSwitch).toHaveAttribute("aria-checked", "false");
      await expect(cycleTime).toHaveValue("06:30");
      await expect(dueBehavior).toHaveValue("tomorrow");
      await expect(slipSwitch).toHaveAttribute("aria-checked", "true");
      await expect(includeAdminsSwitch).toHaveAttribute("aria-checked", "false");
      await expect(openingBalance).toHaveValue("12.34");
      await expect(page.getByText("ไม่รู้จักตัวแปร {qaDraftUnknown}", { exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(0);

      const persistedAfterReset = await CohortGroupModel.findById(fixture.groupId, { settings: 1 }).lean();
      expect(persistedAfterReset?.settings).toMatchObject({
        promptPayId: "0812345678",
        promptPayRecipientName: "QA saved recipient",
        emailTemplateSubject: savedSubject,
        emailTemplateBody: savedBody,
        defaultCycleSendTime: "06:30",
        defaultUrgentDueBehavior: "tomorrow",
        treasuryOpeningBalanceSatang: 1234,
      });

      await page.reload();
      await expect(promptPay).toHaveValue("0812345678");
      await expect(recipient).toHaveValue("QA saved recipient");
      await expect(subject).toHaveValue(savedSubject);
      await expect(body).toHaveValue(savedBody);
      await expect(cycleSwitch).toHaveAttribute("aria-checked", "false");
      await expect(cycleTime).toHaveValue("06:30");
      await expect(dueBehavior).toHaveValue("tomorrow");
      await expect(slipSwitch).toHaveAttribute("aria-checked", "true");
      await expect(includeAdminsSwitch).toHaveAttribute("aria-checked", "false");
      await expect(openingBalance).toHaveValue("12.34");
    } finally {
      await cleanupSettingsFixture(fixture.groupId, email, adminId);
    }
  });

  test("blocks invalid PromptPay, recipient, template, time, and balance combinations", async ({ page, context }) => {
    const fixture = await createRandomTestCohort();
    const token = randomUUID().slice(0, 8);
    const email = `qa-cohort-settings-validation-${token}@ubu.ac.th`;
    let adminId: string | null = null;

    try {
      adminId = await loginAs(context, {
        email,
        name: "QA Cohort Settings Validation",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        groupId: fixture.groupId,
        status: "active",
      });
      await openSettings(page, fixture.cohortCode);

      const promptPaySwitch = page.getByRole("switch", { name: "เปิดรับโอนผ่านพร้อมเพย์ (PromptPay)" });
      const promptPay = page.locator("input#promptPayId");
      const recipient = page.getByLabel("ชื่อผู้รับเงิน (ไม่บังคับ)");
      const subject = page.getByLabel("หัวข้ออีเมล");
      const body = page.getByLabel("เนื้อหาอีเมล");
      const cycleSwitch = page.getByRole("switch", { name: "ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที" });
      const cycleTime = page.locator("#defaultCycleSendTime");
      const dueBehavior = page.getByLabel("วันครบกำหนดเริ่มต้นของรายการด่วน");
      const openingBalance = page.getByLabel("ยอดยกมา (฿)");
      const saveRegion = page.getByRole("region", { name: saveRegionName });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });

      // Establish a valid saved state with PromptPay disabled (empty optional PromptPay ID),
      // and the legacy placeholder that remains intentionally supported.
      const savedSubject = `QA validation subject ${token} {collectionTitle}`;
      const savedBody = `QA validation body ${token} {memberName} {balanceApplied}`;
      await setSwitch(promptPaySwitch, false);
      await subject.fill(savedSubject);
      await body.fill(savedBody);
      await setSwitch(cycleSwitch, false);
      await cycleTime.fill("07:15");
      await dueBehavior.selectOption("tomorrow");
      await openingBalance.fill("10.10");
      await saveButton.click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");

      const persistedValid = await CohortGroupModel.findById(fixture.groupId, { settings: 1 }).lean();
      expect(persistedValid?.settings).toMatchObject({
        promptPayId: "",
        promptPayRecipientName: "",
        emailTemplateSubject: savedSubject,
        emailTemplateBody: savedBody,
        defaultCycleSendTime: "07:15",
        defaultUrgentDueBehavior: "tomorrow",
        treasuryOpeningBalanceSatang: 1010,
      });

      // Each invalid branch is reset to the same saved state before the next branch, so the
      // assertions cover independent validation combinations rather than accumulated drafts.
      await setSwitch(promptPaySwitch, true);
      await promptPay.fill("12345");
      await expect(page.getByText(/PromptPay ID ต้องเป็นเบอร์โทร 10 หลัก/)).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();

      const overlongRecipient = "x".repeat(101);
      await setSwitch(promptPaySwitch, true);
      await promptPay.fill("0812345678");
      await recipient.fill(overlongRecipient);
      await expect(recipient).toHaveAttribute("maxlength", "100");
      await expect(recipient).toHaveValue(overlongRecipient.slice(0, 100));
      await expect(page.getByText("ชื่อผู้รับเงินต้องไม่เกิน 100 ตัวอักษร", { exact: true })).toHaveCount(0);
      await expect(saveButton).toBeEnabled();
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();

      await body.fill(`${savedBody}\n{qaUnknownBody}`);
      await expect(page.getByText("ไม่รู้จักตัวแปร {qaUnknownBody}", { exact: true })).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();

      await cycleTime.fill("");
      await expect(page.getByText("กรุณาระบุเวลาในรูปแบบ HH:MM", { exact: true })).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();

      await openingBalance.fill("123.456");
      await expect(page.getByText("ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง", { exact: true })).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();

      await openingBalance.fill("-1");
      await expect(page.getByText("ยอดยกมาต้องเป็นตัวเลขตั้งแต่ 0 บาทขึ้นไป และมีทศนิยมไม่เกิน 2 ตำแหน่ง", { exact: true })).toBeVisible();
      await expect(saveButton).toBeDisabled();
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();

      // Switching to immediate delivery must not hide an invalid schedule and make the
      // otherwise invalid payload saveable. The API still requires a valid stored time.
      await cycleTime.fill("");
      await expect(saveButton).toBeDisabled();
      await cycleSwitch.click();
      await expect(cycleSwitch).toHaveAttribute("aria-checked", "true");
      await expect(saveButton).toBeDisabled();
    } finally {
      await cleanupSettingsFixture(fixture.groupId, email, adminId);
    }
  });
});
