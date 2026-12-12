import path from "node:path";
import { randomInt, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect, type Locator } from "@playwright/test";

async function setSwitch(control: Locator, checked: boolean): Promise<void> {
  await expect(async () => {
    if ((await control.getAttribute("aria-checked")) !== String(checked)) {
      await control.click();
    }
    await expect(control).toHaveAttribute("aria-checked", String(checked), { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
}
import { loginAs } from "./helpers/login";
import {
  connectE2eDb,
  createRandomTestCohort,
  ensureTestCohort,
  randomTestCohortCode,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { AuditLogModel, CohortGroupModel, CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { adminSettingsFormMessages } from "@/i18n/messages/th/admin/admin";
import { THAI_BANKS } from "@/lib/validation/bank-account";
import { maskPromptPayId } from "@/lib/validation/promptpay-id";

registerTestCohortReservationCleanup();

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
    await expect(page.getByRole("heading", { name: "ช่องทางรับเงิน", level: 2 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "เทมเพลตอีเมล", level: 2 })).toBeVisible();

    const switches = page.getByRole("switch");
    await expect(switches).toHaveCount(5);
    const promptPaySwitch = page.getByRole("switch", { name: "เปิดรับโอนผ่าน PromptPay" });
    await expect(promptPaySwitch).toBeVisible();
    await expect(page.getByRole("switch", { name: "เปิดรับโอนผ่านบัญชีธนาคาร" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "แจ้งเตือนแอดมินเมื่อมีการส่งสลิป" }))
      .not.toHaveAttribute("aria-describedby");
    await expect(page.getByRole("switch", { name: "ส่งอีเมลรอบเก็บเงินอัตโนมัติทันที" }))
      .toHaveAccessibleDescription("มีผลกับรายการจากรอบเก็บเงินเท่านั้น รายการด่วนส่งทันทีเสมอ");
    await expect(page.getByRole("switch", { name: "รวมแอดมินในรายการเก็บเงิน" }))
      .toHaveAccessibleDescription(adminSettingsFormMessages.description3);

    await setSwitch(promptPaySwitch, true);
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

  test("group admin can reset a saved setting draft and block unknown subject placeholders", async ({ page, context }) => {
    const cohortCode = "65";
    const groupIdText = await ensureTestCohort(cohortCode);
    const groupId = new mongoose.Types.ObjectId(groupIdText);
    const email = `e2e-settings-reset-${randomUUID()}@ubu.ac.th`;
    const savedSubject = `E2E saved ${randomUUID().slice(0, 8)} {collectionTitle}`;
    const draftSubject = `E2E draft ${randomUUID().slice(0, 8)} {collectionTitle}`;
    const unknownPlaceholder = "unknownQaPlaceholder";
    let originalSubject = "";
    let adminId: string | null = null;

    try {
      await connectE2eDb();
      const original = await CohortGroupModel.findById(groupId, { "settings.emailTemplateSubject": 1 }).lean();
      originalSubject = original?.settings?.emailTemplateSubject ?? "";
      adminId = await loginAs(context, {
        email,
        name: "E2E Settings Reset",
        isGroupAdmin: true,
        cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohortCode}/settings`);

      const subject = page.getByLabel("หัวข้ออีเมล");
      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" });

      await expect(subject).toHaveValue(originalSubject);
      await subject.fill(savedSubject);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      const saveResponse = page.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/${cohortCode}/settings`) && response.request().method() === "POST",
      );
      await saveButton.click();
      expect((await saveResponse).ok()).toBe(true);
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      await expect(subject).toHaveValue(savedSubject);

      const persistedSaved = await CohortGroupModel.findById(groupId, { "settings.emailTemplateSubject": 1 }).lean();
      expect(persistedSaved?.settings?.emailTemplateSubject).toBe(savedSubject);

      await subject.fill(draftSubject);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await saveRegion.getByRole("button", { name: "คืนค่า" }).click();
      await expect(subject).toHaveValue(savedSubject);
      await expect(saveButton).toHaveCount(0);

      await page.reload();
      await expect(page.getByLabel("หัวข้ออีเมล")).toHaveValue(savedSubject);
      const persistedAfterReset = await CohortGroupModel.findById(groupId, { "settings.emailTemplateSubject": 1 }).lean();
      expect(persistedAfterReset?.settings?.emailTemplateSubject).toBe(savedSubject);

      await subject.fill(`${savedSubject} {${unknownPlaceholder}}`);
      await expect(page.getByText(`ไม่รู้จักตัวแปร {${unknownPlaceholder}}`, { exact: true })).toBeVisible();
      await expect(subject).toHaveAttribute("aria-invalid", "true");
      await expect(saveButton).toBeDisabled();
      const persistedAfterInvalid = await CohortGroupModel.findById(groupId, { "settings.emailTemplateSubject": 1 }).lean();
      expect(persistedAfterInvalid?.settings?.emailTemplateSubject).toBe(savedSubject);
    } finally {
      await connectE2eDb();
      await CohortGroupModel.updateOne(
        { _id: groupId },
        { $set: { "settings.emailTemplateSubject": originalSubject } },
      );
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: new mongoose.Types.ObjectId(adminId) });
      await deleteMockUser(email);
    }
  });

  test("the PromptPay QR preview tracks the ID being typed", async ({ page, context }) => {
    const email = `e2e-settings-qr-${randomUUID()}@ubu.ac.th`;
    const cohortCode = randomTestCohortCode();
    await loginAs(context, { email, name: "E2E Settings QR", isGroupAdmin: true, cohortCode, status: "active" });
    await page.goto(`/admin/${cohortCode}/settings`);

    const promptPaySwitch = page.getByRole("switch", { name: "เปิดรับโอนผ่าน PromptPay" });
    await setSwitch(promptPaySwitch, true);
    const promptPayInput = page.getByLabel("PromptPay ID");
    const qr = page.getByRole("img", { name: /^ตัวอย่าง QR PromptPay/ });
    const savedPromptPayId = (await promptPayInput.inputValue()).replaceAll("-", "");
    // The shared E2E database can retain a previous run's saved ID on the randomly
    // selected cohort. Pick the usual fixture value unless it is already saved, so
    // the unsaved badge always represents a real change.
    const promptPayId = savedPromptPayId === "0812345678" ? "0812345679" : "0812345678";
    const formattedPromptPayId = `${promptPayId.slice(0, 3)}-${promptPayId.slice(3, 6)}-${promptPayId.slice(6)}`;

    // A half-typed or malformed ID must not render a QR — a scannable code for the wrong
    // account is worse than no code, because it looks like confirmation.
    await promptPayInput.fill("08123");
    await expect(qr).toHaveCount(0);
    await expect(page.getByText("กรอก PromptPay ID เพื่อดูตัวอย่าง")).toBeVisible();

    await promptPayInput.fill(promptPayId);
    await expect(qr).toBeVisible();
    await expect(qr).toHaveAttribute("alt", `ตัวอย่าง QR PromptPay สำหรับ ${promptPayId}`);
    // Flags that what's on screen isn't what the app is billing with yet.
    await expect(page.getByText("ยังไม่บันทึก", { exact: true })).toBeVisible();

    // 13-digit national IDs are the other accepted form.
    await promptPayInput.fill("1234567890123");
    await expect(qr).toHaveAttribute("alt", "ตัวอย่าง QR PromptPay สำหรับ 1234567890123");

    await promptPayInput.fill("");
    await expect(qr).toHaveCount(0);

    await promptPayInput.fill(formattedPromptPayId);
    await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation.getByRole("heading", { name: "ยืนยันการตั้งค่า PromptPay?" })).toBeVisible();
    await confirmation.getByRole("button", { name: "ยืนยันบันทึก" }).click();
    const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
    await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
    await expect(saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(0);
    await expect(page.locator("#promptPayId")).toHaveValue(promptPayId);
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
      { label: "ช่องทางรับเงิน", id: "settings-promptpay" },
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

  test("group admin saves the optional PromptPay recipient name and the member can verify it", async ({ page, context }, testInfo) => {
    test.setTimeout(120_000);
    const cohortCode = randomTestCohortCode();
    const adminEmail = `e2e-recipient-admin-${randomUUID()}@ubu.ac.th`;
    const memberEmail = `e2e-recipient-member-${randomUUID()}@ubu.ac.th`;
    const promptPayId = `08${randomInt(0, 100_000_000).toString().padStart(8, "0")}`;
    const studentId = randomTestStudentId(cohortCode);
    const recipientName = "ร้านทดสอบ PromptPay";
    const title = `E2E recipient ${randomUUID()}`;
    await loginAs(context, {
      email: adminEmail,
      name: "E2E Recipient Admin",
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });
    const originalSettings = (await CohortGroupModel.findOne(
      { cohortCode },
      { "settings.promptPayEnabled": 1, "settings.promptPayId": 1, "settings.promptPayRecipientName": 1 },
    ).lean())?.settings;
    let collectionId: mongoose.Types.ObjectId | null = null;
    let paymentId: mongoose.Types.ObjectId | null = null;
    let studentRecordId: string | null = null;

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/${cohortCode}/settings`);
      const promptPaySwitch = page.getByRole("switch", { name: "เปิดรับโอนผ่าน PromptPay" });
      await setSwitch(promptPaySwitch, true);
      await page.getByLabel("PromptPay ID").fill(promptPayId);
      await page.getByLabel("ชื่อผู้รับเงิน (ไม่บังคับ)").fill(`  ${recipientName}  `);
      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation.getByRole("heading", { name: "ยืนยันการตั้งค่า PromptPay?" })).toBeVisible();
      await confirmation.getByRole("button", { name: "ยืนยันบันทึก" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      await expect(page.getByLabel("ชื่อผู้รับเงิน (ไม่บังคับ)")).toHaveValue(recipientName);
      await page.reload();
      await expect(page.getByLabel("ชื่อผู้รับเงิน (ไม่บังคับ)")).toHaveValue(recipientName);
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await page.screenshot({ path: testInfo.outputPath("cohort-promptpay-recipient-390.png"), fullPage: true, caret: "initial" });

      studentRecordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Recipient Member" });
      await createActiveLinkedMember({ email: memberEmail, name: "E2E Recipient Member", studentRecordId });
      await connectE2eDb();
      const member = await UserModel.findOne({ email: memberEmail }).lean();
      expect(member).not.toBeNull();
      const groupId = new mongoose.Types.ObjectId(String(member!.groupId));
      const recordObjectId = new mongoose.Types.ObjectId(studentRecordId);
      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title,
        amountPerMemberSatang: 12500,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{ userId: member!._id, studentRecordId: recordObjectId, studentId, name: member!.name }],
      });
      collectionId = collection._id;
      const payment = await PaymentModel.create({
        groupId,
        collectionId: collection._id,
        userId: member!._id,
        studentRecordId: recordObjectId,
        originalAmountSatang: 12500,
        netAmountDueSatang: 12500,
        status: "unpaid",
      });
      paymentId = payment._id;

      await loginAs(context, { email: memberEmail, name: "E2E Recipient Member", studentRecordId, status: "active" });
      await page.goto(`/payments/${payment._id}`);
      await expect(page.getByText(`ผู้รับเงิน: ${recipientName}`, { exact: true })).toBeVisible();
      await expect(page.getByText("ตรวจสอบชื่อผู้รับเงินให้ตรงกับที่แสดงในแอปธนาคารก่อนยืนยันโอน", { exact: true })).toBeVisible();
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await page.screenshot({ path: testInfo.outputPath("member-promptpay-recipient-390.png"), fullPage: true, caret: "initial" });
      await page.locator("#slip-file").setInputFiles(path.join(__dirname, "..", "..", "src", "app", "icon.png"));
      await expect(page.getByText(`ผู้รับเงิน: ${recipientName}`, { exact: true })).toBeHidden();
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await page.screenshot({ path: testInfo.outputPath("member-promptpay-recipient-qr-collapsed-390.png"), fullPage: true, caret: "initial" });
      const showPromptPayButton = page.getByRole("button", { name: /ดู QR อีกครั้ง/ });
      await expect(showPromptPayButton).toBeVisible();
      await showPromptPayButton.click();
      await expect(page.getByText(`ผู้รับเงิน: ${recipientName}`, { exact: true })).toBeVisible();
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await page.screenshot({ path: testInfo.outputPath("member-promptpay-recipient-qr-reopened-390.png"), fullPage: true, caret: "initial" });
    } finally {
      if (paymentId) await PaymentModel.deleteOne({ _id: paymentId });
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId });
      if (studentRecordId) await deleteStudentRecord(studentId);
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await CohortGroupModel.updateOne(
        { cohortCode },
        {
          $set: {
            "settings.promptPayEnabled": originalSettings?.promptPayEnabled ?? false,
            "settings.promptPayId": originalSettings?.promptPayId ?? "",
            "settings.promptPayRecipientName": originalSettings?.promptPayRecipientName ?? "",
          },
        },
      );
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
    // Exact: the slip verification section has its own "บันทึกการตั้งค่า API" button.
    const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า", exact: true });
    const original = await appNameInput.inputValue();
    const updated = `${original}-e2e-${Date.now()}`;
    const submitted = `  ${updated}  `;

    try {
      await appNameInput.fill(submitted);
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");
      await saveButton.click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");
      await expect(saveButton).toHaveCount(0);
      await expect(appNameInput).toHaveValue(updated);

      await page.reload();
      await expect(page.getByLabel("ชื่อแอป PWA")).toHaveValue(updated);
    } finally {
      await appNameInput.fill(original);
      await saveButton.click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");
    }
  });

  test("payment channels opt in independently, show the branded email preview, and retain disabled details", async ({ page, context }) => {
    test.setTimeout(90_000);
    const email = `e2e-bank-admin-${randomUUID()}@ubu.ac.th`;
    const { cohortCode, groupId } = await createRandomTestCohort();
    const adminId = await loginAs(context, {
      email,
      name: "E2E Bank Admin",
      isGroupAdmin: true,
      cohortCode,
      groupId,
      status: "active",
    });

    const bankName = "ธนาคารกสิกรไทย (KBANK)";
    const accountNumber = "1234567890";
    const promptPayId = "0812345678";
    const bankAccountName = "บัญชีกลางรุ่นทดสอบ";
    const settingsPath = `/admin/${cohortCode}/settings`;
    const promptPaySwitch = page.getByRole("switch", { name: "เปิดรับโอนผ่าน PromptPay" });
    const bankSwitch = page.getByRole("switch", { name: "เปิดรับโอนผ่านบัญชีธนาคาร" });
    const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่ารุ่น" });
    const confirmation = page.getByRole("alertdialog");
    const preview = page.getByTestId("collection-email-preview");
    const previewHtml = preview.locator("iframe");
    const previewFrame = preview.frameLocator("iframe");

    try {
      await CohortGroupModel.updateOne(
        { cohortCode },
        {
          $unset: { "settings.promptPayEnabled": 1, "settings.bankTransferEnabled": 1 },
          $set: {
            "settings.promptPayId": promptPayId,
            "settings.bankName": bankName,
            "settings.bankAccountNumber": accountNumber,
            "settings.bankAccountName": bankAccountName,
          },
        }
      );

      await page.goto(`/admin/${cohortCode}`);
      await expect(page.getByRole("alert").getByText("ยังไม่ได้ตั้งค่าช่องทางรับเงิน")).toBeVisible();

      await page.goto(settingsPath);
      await expect(promptPaySwitch).toHaveAttribute("aria-checked", "false");
      await expect(bankSwitch).toHaveAttribute("aria-checked", "false");
      await expect(page.getByLabel("PromptPay ID")).toHaveCount(0);
      await expect(page.getByLabel("เลขบัญชีธนาคาร")).toHaveCount(0);
      await expect(previewFrame.getByRole("heading", { name: "ค่ากิจกรรมภาควิชา" })).toBeVisible();
      await expect(previewFrame.getByText(/−50\.00 บาท/)).toBeVisible();
      await expect(previewFrame.getByText(/จ่ายผ่าน PromptPay:|โอนเข้าบัญชีธนาคาร/)).toHaveCount(0);
      await page.getByLabel("หัวข้ออีเมล").fill(`แจ้งชำระ ${promptPayId}`);
      await page.getByLabel("เนื้อหาอีเมล").fill("แจ้งชำระ 123 4 56789 0");
      await expect(preview).not.toContainText(promptPayId);
      await expect(previewHtml).not.toHaveAttribute("srcdoc", /123 4 56789 0/);

      await setSwitch(bankSwitch, true);
      const bankSelect = page.locator("#bankNameSelect");
      await bankSelect.click();
      const list = page.getByRole("listbox");
      const bankImages = list.getByRole("option").locator("img");
      await expect(bankImages).toHaveCount(THAI_BANKS.length);
      const sizeClasses = await bankImages.evaluateAll((images) =>
        images.map((image) => {
          const { width, height } = image.getBoundingClientRect();
          return `${width}x${height}`;
        })
      );
      expect(new Set(sizeClasses).size).toBe(1);
      expect(sizeClasses[0]).toMatch(/^([1-9]\d*)x\1$/);
      const other = list.getByRole("option", { name: "อื่นๆ (ระบุชื่อธนาคาร)" });
      await expect(other.locator("svg").first()).toBeAttached();
      await other.click();
      const customBankName = page.getByRole("textbox", { name: "ระบุชื่อธนาคาร", exact: true });
      await customBankName.fill("สหกรณ์ทดสอบ");

      await bankSelect.focus();
      await page.keyboard.press("Enter");
      const kbank = list.getByRole("option", { name: bankName, exact: true });
      await expect(kbank.locator("img")).toBeAttached();
      await kbank.click();
      await expect(customBankName).toHaveCount(0);
      await expect(page.getByLabel("เลขบัญชีธนาคาร")).toHaveValue(accountNumber);
      await expect(previewFrame.getByText("123•••7890", { exact: true })).toBeVisible();
      await expect(previewFrame.getByText(/จ่ายผ่าน PromptPay:/)).toHaveCount(0);
      await page.getByLabel("หัวข้ออีเมล").fill("หัวข้อทดสอบ {collectionTitle}");
      await page.getByLabel("เนื้อหาอีเมล").fill("เนื้อหาทดสอบ {paymentChannels}");
      await expect(preview.getByText("หัวข้อทดสอบ ค่ากิจกรรมภาควิชา", { exact: true })).toBeVisible();
      await expect(previewFrame.getByText(/เนื้อหาทดสอบ/)).toBeVisible();
      await expect(previewHtml).not.toHaveAttribute("srcdoc", /1234567890|123-4-56789-0/);
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await expect(confirmation.getByRole("heading", { name: "ยืนยันการเปลี่ยนบัญชีธนาคาร?" })).toBeVisible();
      await expect(confirmation).toContainText("123•••7890");
      await confirmation.getByRole("button", { name: "ยืนยันบันทึก" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      await page.reload();
      await expect(bankSwitch).toHaveAttribute("aria-checked", "true");
      await expect(promptPaySwitch).toHaveAttribute("aria-checked", "false");

      await page.goto(`/admin/${cohortCode}`);
      await expect(page.getByRole("alert").getByText("ยังไม่ได้ตั้งค่าช่องทางรับเงิน")).toHaveCount(0);

      await page.goto(settingsPath);
      await setSwitch(promptPaySwitch, true);
      await expect(page.getByLabel("PromptPay ID")).toHaveValue(promptPayId);
      await expect(previewFrame.getByText(maskPromptPayId(promptPayId), { exact: true })).toBeVisible();
      await expect(previewFrame.getByRole("img")).toBeVisible();
      await expect(previewHtml).not.toHaveAttribute("srcdoc", /0812345678|1234567890|123-4-56789-0/);
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await confirmation.getByRole("button", { name: "ยืนยันบันทึก" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      await page.reload();
      await expect(promptPaySwitch).toHaveAttribute("aria-checked", "true");
      await expect(bankSwitch).toHaveAttribute("aria-checked", "true");

      await setSwitch(bankSwitch, false);
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      await confirmation.getByRole("button", { name: "ยืนยันบันทึก" }).click();
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าแล้ว");
      await page.reload();
      await expect(bankSwitch).toHaveAttribute("aria-checked", "false");
      await expect(promptPaySwitch).toHaveAttribute("aria-checked", "true");
      await expect(previewFrame.getByText(/โอนเข้าบัญชีธนาคาร/)).toHaveCount(0);
      expect((await CohortGroupModel.findById(groupId).lean())?.settings).toMatchObject({
        promptPayEnabled: true,
        bankTransferEnabled: false,
        bankAccountNumber: accountNumber,
      });
    } finally {
      if (adminId) await AuditLogModel.deleteMany({ actorUserId: new mongoose.Types.ObjectId(adminId) });
      await deleteMockUser(email);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });
});
