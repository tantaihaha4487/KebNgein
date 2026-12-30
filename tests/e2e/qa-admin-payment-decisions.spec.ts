import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import mongoose from "mongoose";
import sharp from "sharp";
import { makeSlipQrImage } from "../setup/slip-qr-fixture";
import { loginAs } from "./helpers/login";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import {
  AuditLogModel,
  CohortGroupModel,
  CollectionModel,
  NotificationJobModel,
  PaymentModel,
  SlipSubmissionModel,
  UserModel,
} from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";

registerTestCohortReservationCleanup();

const SLIP_FIXTURE = path.resolve(__dirname, "../../src/app/icon.png");
const AMOUNT_SATANG = 10_000;

type PaymentDecisionFixture = {
  cohortCode: string;
  groupId: mongoose.Types.ObjectId;
  studentId: string;
  studentRecordId: string;
  memberEmail: string;
  adminEmail: string;
  collectionId: mongoose.Types.ObjectId;
  paymentId: mongoose.Types.ObjectId;
  slipId: mongoose.Types.ObjectId;
  title: string;
};

async function createPaymentDecisionFixture(kind: "approve" | "reject"): Promise<PaymentDecisionFixture> {
  const token = randomUUID();
  const { cohortCode, groupId: groupIdText } = await createRandomTestCohort();
  const groupId = new mongoose.Types.ObjectId(groupIdText);
  const studentId = randomTestStudentId(cohortCode);
  const memberEmail = `e2e-qa-payment-${kind}-member-${token}@ubu.ac.th`;
  const adminEmail = `e2e-qa-payment-${kind}-admin-${token}@ubu.ac.th`;
  const memberName = `นักศึกษาทดสอบตัดสินใจ ${kind}`;
  const title = `E2E QA ตัดสินใจสลิป ${kind} ${token}`;
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
  await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
  await connectE2eDb();

  const member = await UserModel.findOne({ email: memberEmail }).lean();
  if (!member) throw new Error(`Could not create ${kind} payment fixture member`);

  const collectionId = new mongoose.Types.ObjectId();
  const paymentId = new mongoose.Types.ObjectId();
  const slipId = new mongoose.Types.ObjectId();
  const slipBytes = await readFile(SLIP_FIXTURE);
  const slipFileId = await uploadSlipFile(slipBytes, `qa-payment-${kind}-${token}.png`, "image/png");

  await CollectionModel.create({
    _id: collectionId,
    groupId,
    type: "urgent",
    title,
    reason: "การทดสอบตัดสินใจสลิป",
    amountPerMemberSatang: AMOUNT_SATANG,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    status: "active",
    memberSnapshot: [{
      userId: member._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      studentId,
      name: memberName,
    }],
  });
  await PaymentModel.create({
    _id: paymentId,
    groupId,
    collectionId,
    userId: member._id,
    studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
    originalAmountSatang: AMOUNT_SATANG,
    netAmountDueSatang: AMOUNT_SATANG,
    status: "pending_review",
    activeSlipSubmissionId: slipId,
  });
  await SlipSubmissionModel.create({
    _id: slipId,
    groupId,
    paymentId,
    userId: member._id,
    gridfsFileId: slipFileId,
    fileHash: `qa-payment-${kind}-${token}`,
    mimeType: "image/png",
    fileSize: slipBytes.byteLength,
    submittedPaidAmountSatang: AMOUNT_SATANG,
    ocrExtractedAmountSatang: AMOUNT_SATANG,
    ocrExtractedReferenceId: "000OCRabc",
    qrTransaction: null,
    ocrExtractedReceiverText: "กองทุนทดสอบ KebNgein",
    memberNote: "สลิปสำหรับการทดสอบ E2E เท่านั้น",
  });

  return {
    cohortCode,
    groupId,
    studentId,
    studentRecordId,
    memberEmail,
    adminEmail,
    collectionId,
    paymentId,
    slipId,
    title,
  };
}

async function cleanupPaymentDecisionFixture(fixture: PaymentDecisionFixture): Promise<void> {
  await connectE2eDb();
  await NotificationJobModel.deleteMany({ paymentId: fixture.paymentId });
  const slips = await SlipSubmissionModel.find({ paymentId: fixture.paymentId, groupId: fixture.groupId }, { gridfsFileId: 1 }).lean();
  await SlipSubmissionModel.deleteMany({ paymentId: fixture.paymentId, groupId: fixture.groupId });
  await PaymentModel.deleteMany({ _id: fixture.paymentId });
  await CollectionModel.deleteMany({ _id: fixture.collectionId });
  await AuditLogModel.deleteMany({ groupId: fixture.groupId });
  await Promise.all(slips.map((slip) => deleteSlipFile(slip.gridfsFileId).catch(() => undefined)));
  await deleteMockUser(fixture.memberEmail);
  await deleteMockUser(fixture.adminEmail);
  await deleteStudentRecord(fixture.studentId);
  await CohortGroupModel.deleteOne({ _id: fixture.groupId });
}

test.describe("QA group-admin payment decisions", () => {
  test("locks the default amount and submits only an explicitly edited amount", async ({ page, context }, testInfo) => {
    test.setTimeout(120_000);
    const fixture = await createPaymentDecisionFixture("approve");
    try {
      await loginAs(context, {
        email: fixture.adminEmail,
        name: "ผู้ดูแลทดสอบ",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${fixture.cohortCode}/payments/${fixture.paymentId}`);
      await page.waitForLoadState("networkidle");
      const trigger = page.getByRole("button", { name: "อนุมัติ", exact: true });
      await trigger.click();
      const dialog = page.getByRole("dialog");
      const amount = dialog.getByLabel("ยอดที่จ่ายจริง (฿)");
      const edit = dialog.getByRole("button", { name: "แก้ไขยอด" });
      const confirm = dialog.getByRole("button", { name: /^อนุมัติ(?:ยอดใหม่)? \d/ });
      const review = dialog.getByRole("button", { name: "ตรวจทานยอด" });
      const cancelEdit = dialog.getByRole("button", { name: "ยกเลิกการแก้ไข" });
      const heading = dialog.getByRole("heading", { name: "อนุมัติสลิป" });
      await expect(heading).toBeFocused();
      await expect(amount).toHaveCount(0);
      await page.keyboard.press("Space");
      await page.keyboard.press("Enter");
      await expect(amount).toHaveCount(0);
      await expect(confirm).toHaveAccessibleName(/100\.00/);
      await dialog.getByRole("checkbox", { name: "มีเลขรายการโอน", exact: true }).uncheck();
      await dialog.getByLabel("เหตุผลที่อนุมัติโดยไม่มีเลขรายการ").fill("ตรวจยอดเงินเข้าจากแอปธนาคารแล้ว");
      await dialog.getByRole("checkbox", { name: "ตรวจยอดเงินเข้าแล้ว", exact: true }).check();
      await expect(confirm).toBeEnabled();
      await expect(dialog.getByLabel("หมายเหตุ (ถ้ามี)")).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "เพิ่มหมายเหตุ" })).toBeVisible();
      // The fixture is synthetic; capture the actual rendered dialog in both projects.
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await dialog.locator("#approve-review-body").evaluate((element) => { element.scrollTop = 0; });
      await expect.poll(() => dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath("amount-locked.png"), animations: "disabled" });
      await edit.click();
      await expect(amount).toBeFocused();
      await expect(amount).toHaveValue("100");
      await page.keyboard.press("ArrowUp");
      await expect(amount).toHaveValue("100");
      await expect(confirm).toHaveCount(0);
      await amount.fill("125");
      await expect(dialog.getByText("เพิ่มเครดิตของสมาชิก", { exact: false })).toBeVisible();
      await expect(dialog.locator("#approve-original-amount")).toContainText("100.00");
      await dialog.locator("#approve-edit-body").evaluate((element) => { element.scrollTop = 0; });
      await expect.poll(() => dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await expect(review).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath("amount-edited.png"), animations: "disabled" });
      await cancelEdit.click();
      await expect(edit).toBeFocused();
      await expect(amount).toHaveCount(0);
      await expect(confirm).toHaveAccessibleName(/100\.00/);
      await edit.click();
      await amount.fill("130");
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await trigger.click();
      await expect(amount).toHaveCount(0);
      await expect(confirm).toHaveAccessibleName(/100\.00/);
      await edit.click();
      await expect(amount).toHaveValue("100");
      await amount.fill("125");
      // Enter stages the amount only; the next Enter on the neutral heading cannot approve.
      await amount.press("Enter");
      await expect(heading).toBeFocused();
      await expect(amount).toHaveCount(0);
      await expect(confirm).toHaveAccessibleName(/ยอดใหม่ 125\.00/);
      await expect(dialog.getByLabel("เหตุผลที่อนุมัติโดยไม่มีเลขรายการ")).toHaveValue("ตรวจยอดเงินเข้าจากแอปธนาคารแล้ว");
      await expect(dialog.getByRole("checkbox", { name: "ตรวจยอดเงินเข้าแล้ว", exact: true })).toBeChecked();
      await page.keyboard.press("Enter");
      expect((await PaymentModel.findById(fixture.paymentId).lean())?.status).toBe("pending_review");
      await dialog.locator("#approve-review-body").evaluate((element) => { element.scrollTop = 0; });
      await expect.poll(() => dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: testInfo.outputPath("amount-reviewed.png"), animations: "disabled" });
      await dialog.getByRole("button", { name: "ใช้ยอดเดิม" }).click();
      await expect(edit).toBeFocused();
      await expect(confirm).toHaveAccessibleName(/100\.00/);
      await edit.click();
      await amount.fill("100.00");
      await review.click();
      await expect(confirm).toHaveAccessibleName("อนุมัติ 100.00 บาท");
      // Long allowed amount on a narrow display: CTA stays inside the dialog and viewport.
      const originalViewport = page.viewportSize();
      await page.setViewportSize({ width: 320, height: 660 });
      await edit.click();
      await amount.fill("1000000");
      await review.click();
      await expect(confirm).toHaveAccessibleName("อนุมัติยอดใหม่ 1,000,000.00 บาท");
      await expect.poll(() => confirm.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await expect.poll(() => dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
      await dialog.getByRole("button", { name: "ใช้ยอดเดิม" }).click();
      if (originalViewport) await page.setViewportSize(originalViewport);
      await edit.click();
      await amount.fill("125");
      await review.click();
      await expect(confirm).toHaveAccessibleName(/ยอดใหม่ 125\.00/);
      const responsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${fixture.cohortCode}/payments/${fixture.paymentId}/approve`),
      );
      await confirm.click();
      const response = await responsePromise;
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON()).toMatchObject({ paidAmountBaht: 125 });
      await expect(dialog).toBeHidden();
      await expect.poll(async () => {
        const payment = await PaymentModel.findById(fixture.paymentId).lean();
        return { status: payment?.status, amount: payment?.paidAmountSatang };
      }).toEqual({ status: "paid", amount: 12_500 });
    } finally {
      await cleanupPaymentDecisionFixture(fixture);
    }
  });

  test("approves a payment from its detail dialog and completes the collection", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createPaymentDecisionFixture("approve");

    try {
      // Distinct values catch an accidental reset to OCR or amount due instead
      // of the member-submitted value when approval is locked.
      await SlipSubmissionModel.updateOne(
        { _id: fixture.slipId, groupId: fixture.groupId },
        { $set: { submittedPaidAmountSatang: 9_000, ocrExtractedAmountSatang: 9_500 } },
      );
      await loginAs(context, {
        email: fixture.adminEmail,
        name: "ผู้ดูแลทดสอบอนุมัติ",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });

      const detailUrl = `/admin/${fixture.cohortCode}/payments/${fixture.paymentId}`;
      await page.goto(detailUrl, { waitUntil: "commit" });
      // The detail page is server-rendered, but the review controls are a client
      // component. Wait for the initial navigation to settle before clicking the
      // trigger so the click is handled after hydration.
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("button", { name: "อนุมัติ", exact: true })).toBeVisible();

      await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
      const approveDialog = page.getByRole("dialog");
      await expect(approveDialog).toBeVisible();
      await expect(approveDialog.getByRole("textbox", { name: "เลขรายการโอน", exact: true })).toHaveValue("000OCRabc");
      await approveDialog.getByRole("checkbox", { name: "มีเลขรายการโอน", exact: true }).uncheck();
      await approveDialog.getByLabel("เหตุผลที่อนุมัติโดยไม่มีเลขรายการ").fill("ตรวจยอดเงินเข้าแล้วจากแอปธนาคาร");
      await expect(approveDialog.getByRole("button", { name: /^อนุมัติ(?:ยอดใหม่)? \d/ })).toBeDisabled();
      await approveDialog.getByRole("checkbox", { name: "ตรวจยอดเงินเข้าแล้ว", exact: true }).check();
      const amountInput = approveDialog.getByLabel("ยอดที่จ่ายจริง (฿)");
      const editAmount = approveDialog.getByRole("button", { name: "แก้ไขยอด" });
      const reviewAmount = approveDialog.getByRole("button", { name: "ตรวจทานยอด" });
      const confirmAmount = approveDialog.getByRole("button", { name: /^อนุมัติ(?:ยอดใหม่)? \d/ });
      await expect(amountInput).toHaveCount(0);
      await expect(confirmAmount).toHaveAccessibleName("อนุมัติ 90.00 บาท");
      await approveDialog.getByRole("button", { name: "เพิ่มหมายเหตุ" }).click();
      const noteField = approveDialog.getByLabel("หมายเหตุ (ถ้ามี)");
      await expect(noteField).toBeFocused();
      await noteField.fill("ตรวจสลิปแล้ว");
      await editAmount.click();
      await expect(amountInput).toHaveValue("90");
      await amountInput.fill("0");
      await expect(reviewAmount).toBeDisabled();
      await expect(amountInput).toHaveAttribute("aria-invalid", "true");
      await expect(approveDialog.locator("#approve-amount-error")).toHaveText(
        "กรอกยอดมากกว่า 0 บาท",
      );
      expect((await PaymentModel.findById(fixture.paymentId).lean())?.status).toBe("pending_review");
      await amountInput.fill("120");
      await reviewAmount.click();
      await expect(confirmAmount).toHaveAccessibleName(/120\.00/);
      await expect(noteField).toHaveValue("ตรวจสลิปแล้ว");
      await approveDialog.getByRole("button", { name: "ใช้ยอดเดิม" }).click();
      await expect(amountInput).toHaveCount(0);
      await expect(confirmAmount).toHaveAccessibleName("อนุมัติ 90.00 บาท");
      await expect(approveDialog.locator("#approve-amount-error")).toHaveCount(0);
      await editAmount.click();
      await amountInput.fill("115");
      await reviewAmount.click();
      await expect(confirmAmount).toHaveAccessibleName(/115\.00/);
      await page.keyboard.press("Escape");
      await expect(approveDialog).toBeHidden();
      await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
      await expect(amountInput).toHaveCount(0);
      await expect(confirmAmount).toHaveAccessibleName("อนุมัติ 90.00 บาท");
      const approveResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${fixture.cohortCode}/payments/${fixture.paymentId}/approve`),
      );
      await approveDialog.getByRole("button", { name: /^อนุมัติ(?:ยอดใหม่)? \d/ }).click();
      const approveResponse = await approveResponsePromise;
      expect(approveResponse.status()).toBe(200);
      expect(approveResponse.request().postDataJSON()).toMatchObject({ paidAmountBaht: 90, note: "ตรวจสลิปแล้ว" });
      expect(await approveResponse.json()).toEqual({ ok: true });

      await expect(approveDialog).toBeHidden();
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByText("จ่ายแล้ว", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("button", { name: "อนุมัติ", exact: true })).toHaveCount(0);
      await expect(page.getByText("อนุมัติโดยไม่มีเลขรายการ", { exact: true })).toBeVisible();
      const approvedAmountRow = page.getByText("ยอดที่อนุมัติจริง", { exact: true }).locator("xpath=..");
      await expect(approvedAmountRow.getByText("90.00", { exact: true })).toBeVisible();

      await expect.poll(async () => {
        const [payment, collection] = await Promise.all([
          PaymentModel.findById(fixture.paymentId).lean(),
          CollectionModel.findById(fixture.collectionId).lean(),
        ]);
        return {
          paymentStatus: payment?.status,
          paidAmountSatang: payment?.paidAmountSatang,
          collectionStatus: collection?.status,
        };
      }).toEqual({
        paymentStatus: "paid",
        paidAmountSatang: 9_000,
        collectionStatus: "completed",
      });
    } finally {
      await cleanupPaymentDecisionFixture(fixture);
    }
  });

  test("reads a replacement's QR, compares OCR, and blocks the same reference across cohorts", async ({ page, context }, testInfo) => {
    test.setTimeout(120_000);
    const first = await createPaymentDecisionFixture("approve");
    const second = await createPaymentDecisionFixture("approve");
    const referenceId = "00Qa" + randomUUID().replaceAll("-", "").slice(0, 16);
    const firstImage = await makeSlipQrImage("004", referenceId);
    const secondImage = await sharp(firstImage).rotate(90).jpeg({ quality: 62 }).toBuffer();

    async function uploadAsMember(fixture: PaymentDecisionFixture, buffer: Buffer, type: "png" | "jpeg", ocrReferenceId: string) {
      await loginAs(context, {
        email: fixture.memberEmail,
        cohortCode: fixture.cohortCode,
        studentRecordId: fixture.studentRecordId,
      });
      const upload = await context.request.post(`/api/member/payments/${fixture.paymentId}/slip`, {
        multipart: {
          file: { name: `slip.${type}`, mimeType: `image/${type}`, buffer },
          paidAmountBaht: "100",
          ocrReferenceId,
        },
      });
      expect(upload.status()).toBe(200);
      const { slipSubmissionId } = await upload.json();
      const slip = await SlipSubmissionModel.findById(slipSubmissionId).lean();
      expect(slip?.qrTransaction).toEqual({ bankCode: "004", referenceId });
      return String(slipSubmissionId);
    }

    async function signInAsAdmin(fixture: PaymentDecisionFixture) {
      await loginAs(context, { email: fixture.adminEmail, cohortCode: fixture.cohortCode, isGroupAdmin: true });
    }

    try {
      const firstSlip = await uploadAsMember(first, firstImage, "png", referenceId);
      const secondSlip = await uploadAsMember(second, secondImage, "jpeg", "00WrongOCR");
      await signInAsAdmin(first);
      await page.goto(`/admin/${first.cohortCode}/payments/${first.paymentId}`);
      await expect(page.getByText("เลขจาก QR และ OCR ตรงกัน", { exact: true })).toBeVisible();
      const originalPath = `/api/admin/${first.cohortCode}/payments/${first.paymentId}/approve`;
      const stale = await context.request.post(originalPath, {
        data: { slipSubmissionId: String(first.slipId), paidAmountBaht: 100 },
      });
      expect(stale.status()).toBe(409);
      // Verify the usual QR-backed approval is genuinely one final action. No
      // optional note, editable amount or manual bank controls before confirmation.
      await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
      const dialog = page.getByRole("dialog");
      const confirm = dialog.getByRole("button", { name: "อนุมัติ 100.00 บาท", exact: true });
      await expect(dialog.getByRole("heading", { name: "อนุมัติสลิป" })).toBeFocused();
      await expect(dialog.getByLabel("ยอดที่จ่ายจริง (฿)")).toHaveCount(0);
      await expect(dialog.getByRole("checkbox", { name: "ตรวจยอดเงินเข้าแล้ว" })).toHaveCount(0);
      await expect(dialog.getByLabel("หมายเหตุ (ถ้ามี)")).toHaveCount(0);
      await expect(confirm).toBeEnabled();
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
      await page.screenshot({ path: testInfo.outputPath("amount-qr-default.png"), animations: "disabled" });
      const approvedPromise = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith(originalPath));
      await confirm.click();
      const approved = await approvedPromise;
      expect(approved.status()).toBe(200);
      expect(approved.request().postDataJSON()).toMatchObject({ slipSubmissionId: firstSlip, paidAmountBaht: 100 });
      await expect(dialog).toBeHidden();

      await signInAsAdmin(second);
      await page.goto(`/admin/${second.cohortCode}/payments/${second.paymentId}`);
      // The alert adds guidance after the shared message: one transfer pays one payment.
      await expect(page.getByText(/^เลขรายการนี้ถูกใช้ชำระแล้ว หนึ่งรายการโอนใช้ชำระได้รายการเดียว/)).toBeVisible();
      await expect(page.getByText("00WrongOCR", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "อนุมัติ", exact: true })).toBeDisabled();
      const duplicate = await context.request.post(`/api/admin/${second.cohortCode}/payments/${second.paymentId}/approve`, {
        data: { slipSubmissionId: secondSlip, paidAmountBaht: 100 },
      });
      expect(duplicate.status()).toBe(409);
      expect(await duplicate.json()).toEqual({ error: "เลขรายการนี้ถูกใช้ชำระแล้ว" });
      expect((await PaymentModel.findById(second.paymentId).lean())?.status).toBe("pending_review");
    } finally {
      await cleanupPaymentDecisionFixture(first);
      await cleanupPaymentDecisionFixture(second);
    }
  });

  test("stops a manual reference already paid under another bank code until the admin confirms", async ({ page, context }) => {
    test.setTimeout(120_000);
    const first = await createPaymentDecisionFixture("approve");
    const second = await createPaymentDecisionFixture("approve");
    const referenceId = "00Qb" + randomUUID().replaceAll("-", "").slice(0, 16);

    try {
      // The fixture slips have no QR, so both go through the manual reference path.
      await loginAs(context, { email: first.adminEmail, cohortCode: first.cohortCode, isGroupAdmin: true });
      const firstApproval = await context.request.post(`/api/admin/${first.cohortCode}/payments/${first.paymentId}/approve`, {
        data: {
          slipSubmissionId: String(first.slipId),
          paidAmountBaht: 100,
          manualSlipReview: { confirmedBankDeposit: true, transaction: { bankCode: "004", referenceId } },
        },
      });
      expect(firstApproval.status()).toBe(200);

      await SlipSubmissionModel.updateOne(
        { _id: second.slipId, groupId: second.groupId },
        { $set: { ocrExtractedReferenceId: referenceId } },
      );
      await loginAs(context, { email: second.adminEmail, cohortCode: second.cohortCode, isGroupAdmin: true });
      await page.goto(`/admin/${second.cohortCode}/payments/${second.paymentId}`, { waitUntil: "commit" });
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
      const approveDialog = page.getByRole("dialog");
      await expect(approveDialog.getByRole("textbox", { name: "เลขรายการโอน", exact: true })).toHaveValue(referenceId);
      // A mistyped sending bank would otherwise form a new key for the same transfer.
      await approveDialog.getByLabel("รหัสธนาคารต้นทาง").fill("006");
      await approveDialog.getByRole("checkbox", { name: "ตรวจยอดเงินเข้าแล้ว", exact: true }).check();
      const approvePath = `/api/admin/${second.cohortCode}/payments/${second.paymentId}/approve`;
      const flaggedPromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && response.url().endsWith(approvePath));
      await approveDialog.getByRole("button", { name: /^อนุมัติ(?:ยอดใหม่)? \d/ }).click();
      expect((await flaggedPromise).status()).toBe(409);
      await expect(approveDialog.getByText(/เลขรายการนี้เคยใช้ชำระแล้วกับรหัสธนาคารอื่น/)).toBeInViewport();
      await expect(approveDialog.getByRole("checkbox", { name: "ตรวจแล้วว่าเป็นคนละรายการโอน", exact: true })).toBeFocused();
      await expect(approveDialog.getByRole("button", { name: /^อนุมัติ(?:ยอดใหม่)? \d/ })).toBeDisabled();
      expect((await PaymentModel.findById(second.paymentId).lean())?.status).toBe("pending_review");

      await approveDialog.getByRole("checkbox", { name: "ตรวจแล้วว่าเป็นคนละรายการโอน", exact: true }).check();
      const approvedPromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && response.url().endsWith(approvePath));
      await approveDialog.getByRole("button", { name: /^อนุมัติ(?:ยอดใหม่)? \d/ }).click();
      expect((await approvedPromise).status()).toBe(200);
      await expect(approveDialog).toBeHidden();
      const approved = await PaymentModel.findById(second.paymentId).lean();
      expect(approved?.status).toBe("paid");
      expect(approved?.approvedSlipTransactionKey).toBe(`006:${referenceId}`);
      expect(approved?.slipTransactionReview?.confirmedDistinctReference).toBe(true);
    } finally {
      await cleanupPaymentDecisionFixture(first);
      await cleanupPaymentDecisionFixture(second);
    }
  });

  test("rejects a payment only after a reason and persists the queued notice", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createPaymentDecisionFixture("reject");
    const rejectionReason = "ยอดโอนไม่ตรงกับรายการทดสอบ";

    try {
      const adminId = await loginAs(context, {
        email: fixture.adminEmail,
        name: "ผู้ดูแลทดสอบปฏิเสธ",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });

      const detailUrl = `/admin/${fixture.cohortCode}/payments/${fixture.paymentId}`;
      await page.goto(detailUrl, { waitUntil: "commit" });
      // The detail page is server-rendered, but the review controls are a client
      // component. Wait for the initial navigation to settle before clicking the
      // trigger so the click is handled after hydration.
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible({ timeout: 20_000 });
      await page.getByRole("button", { name: "ปฏิเสธ", exact: true }).click();

      const rejectDialog = page.getByRole("alertdialog");
      const reasonInput = rejectDialog.getByLabel("เหตุผล");
      const rejectConfirm = rejectDialog.getByRole("button", { name: "ยืนยันปฏิเสธ" });
      await expect(reasonInput).toBeFocused();
      await expect(rejectConfirm).toBeDisabled();
      await reasonInput.fill("   ");
      await expect(rejectConfirm).toBeDisabled();
      await reasonInput.fill(rejectionReason);
      await expect(rejectConfirm).toBeEnabled();

      const rejectResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${fixture.cohortCode}/payments/${fixture.paymentId}/reject`),
      );
      await rejectConfirm.click();
      const rejectResponse = await rejectResponsePromise;
      expect(rejectResponse.status()).toBe(200);
      expect(await rejectResponse.json()).toEqual({ ok: true });

      await expect(rejectDialog).toBeHidden();
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByText("สลิปไม่ผ่าน", { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(`เหตุผลที่ปฏิเสธ: ${rejectionReason}`, { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "ปฏิเสธ", exact: true })).toHaveCount(0);

      await expect.poll(async () => {
        const [payment, collection, notification] = await Promise.all([
          PaymentModel.findById(fixture.paymentId).lean(),
          CollectionModel.findById(fixture.collectionId).lean(),
          NotificationJobModel.findOne({ paymentId: fixture.paymentId, type: "payment_rejected" }).lean(),
        ]);
        return {
          paymentStatus: payment?.status,
          rejectionReason: payment?.rejectionReason,
          reviewedBy: payment?.reviewedBy ? String(payment.reviewedBy) : null,
          collectionStatus: collection?.status,
          notificationStatus: notification?.status,
          queuedReason: notification?.templateData &&
            typeof notification.templateData === "object" &&
            "rejectionReason" in notification.templateData
            ? String(notification.templateData.rejectionReason)
            : null,
        };
      }).toEqual({
        paymentStatus: "rejected",
        rejectionReason,
        reviewedBy: adminId,
        collectionStatus: "active",
        notificationStatus: "queued",
        queuedReason: rejectionReason,
      });
    } finally {
      await cleanupPaymentDecisionFixture(fixture);
    }
  });
});
