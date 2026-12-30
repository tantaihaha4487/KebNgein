import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import mongoose from "mongoose";
import { loginAs } from "./helpers/login";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";

registerTestCohortReservationCleanup();

const CAPTURE_BEFORE = process.env.C10_CAPTURE_BEFORE === "1";

async function createSyntheticSlipPng(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 420;
    canvas.height = 760;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create the synthetic slip fixture");

    context.fillStyle = "#eef2f7";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#ffffff";
    context.fillRect(18, 18, 384, 724);
    context.fillStyle = "#0f766e";
    context.fillRect(18, 18, 384, 168);
    context.fillStyle = "#ffffff";
    context.font = "bold 22px Arial, sans-serif";
    context.fillText("EXAMPLE BANK", 42, 65);
    context.font = "14px Arial, sans-serif";
    context.fillText("SYNTHETIC · TEST ONLY", 42, 96);
    context.fillText("MOBILE TRANSFER", 42, 137);

    context.fillStyle = "#334155";
    context.textAlign = "center";
    context.font = "bold 19px Arial, sans-serif";
    context.fillText("TRANSFER SUCCESSFUL", 210, 236);
    context.fillStyle = "#0f172a";
    context.font = "bold 44px Arial, sans-serif";
    context.fillText("฿ 440.00", 210, 310);
    context.textAlign = "left";
    context.strokeStyle = "#cbd5e1";
    context.beginPath();
    context.moveTo(42, 360);
    context.lineTo(378, 360);
    context.stroke();

    context.fillStyle = "#64748b";
    context.font = "13px Arial, sans-serif";
    context.fillText("TO", 42, 402);
    context.fillText("DATE & TIME", 42, 500);
    context.fillText("REFERENCE", 42, 598);
    context.fillStyle = "#0f172a";
    context.font = "bold 17px Arial, sans-serif";
    context.fillText("KEBNGEIN TEST FUND", 42, 432);
    context.fillText("22 OCT 2026 22:39", 42, 530);
    context.fillText("TXN-C10-2026-1044", 42, 628);
    context.fillStyle = "#e2e8f0";
    context.fillRect(42, 674, 226, 32);
    context.fillStyle = "#64748b";
    context.font = "12px Arial, sans-serif";
    context.fillText("SAMPLE FOR UI REVIEW", 52, 695);
    return canvas.toDataURL("image/png");
  });
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
}

test("admin member balance and slip decision stay clear at desktop and mobile widths", async ({ page, context }, testInfo) => {
  test.setTimeout(120_000);
  const memberEmail = `e2e-c10-member-${randomUUID()}@ubu.ac.th`;
  const adminEmail = `e2e-c10-admin-${randomUUID()}@ubu.ac.th`;
  const memberName = "นักศึกษาทดสอบ รอบสิบ";
  const { cohortCode, groupId: groupIdText } = await createRandomTestCohort();
  const groupId = new mongoose.Types.ObjectId(groupIdText);
  const studentId = randomTestStudentId(cohortCode);
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
  let slipFileId: mongoose.Types.ObjectId | null = null;
  let paymentId: mongoose.Types.ObjectId | null = null;
  let slipId: mongoose.Types.ObjectId | null = null;
  let collectionId: mongoose.Types.ObjectId | null = null;

  try {
    await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
    await connectE2eDb();
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    if (!member) throw new Error("C10 review fixture member was not created");

    collectionId = new mongoose.Types.ObjectId();
    paymentId = new mongoose.Types.ObjectId();
    slipId = new mongoose.Types.ObjectId();
    const slipBytes = await createSyntheticSlipPng(page);
    slipFileId = await uploadSlipFile(slipBytes, "c10-review-fixture.png", "image/png");

    await CollectionModel.create({
      _id: collectionId,
      groupId,
      type: "urgent",
      title: "ค่ากิจกรรมภาคสนาม",
      amountPerMemberSatang: 45000,
      dueDate: new Date("2026-10-30T17:00:00.000Z"),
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
      originalAmountSatang: 45000,
      netAmountDueSatang: 45000,
      status: "pending_review",
      activeSlipSubmissionId: slipId,
    });
    await SlipSubmissionModel.create({
      _id: slipId,
      groupId,
      paymentId,
      userId: member._id,
      gridfsFileId: slipFileId,
      fileHash: `c10-${randomUUID()}`,
      mimeType: "image/png",
      fileSize: slipBytes.byteLength,
      submittedPaidAmountSatang: 44000,
      ocrExtractedAmountSatang: 44500,
      ocrExtractedDateTime: new Date("2026-10-22T15:39:00.000Z"),
      ocrExtractedReferenceId: "TXN-C10-2026-1044",
      ocrExtractedReceiverText: "กองทุนกิจกรรมรุ่นทดสอบ",
      ocrRawText: "EXAMPLE BANK\nผู้รับ: กองทุนกิจกรรมรุ่นทดสอบ\nจำนวนเงิน: 445.00\nเลขอ้างอิง: TXN-C10-2026-1044",
      memberNote: "โอนจากบัญชีธนาคารตัวอย่าง",
    });
    await MemberBalanceLedgerModel.create({
      groupId,
      userId: member._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      sourceType: "underpayment",
      amountDeltaSatang: -15000,
      balanceAfterSatang: -15000,
      reason: "ยอดค้างเดิมจากรายการทดสอบ",
    });
    await UserModel.updateOne({ _id: member._id }, { $set: { balanceSatang: -15000 } });

    await loginAs(context, {
      email: adminEmail,
      name: "ผู้ดูแลทดสอบ",
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });

    const reviewUrl = `/admin/${cohortCode}/payments/${paymentId}`;
    const memberUrl = `/admin/${cohortCode}/members/${member._id}`;
    const captureDir = path.resolve(__dirname, "..", "..", "artifacts", "c10", "admin-detail-review", CAPTURE_BEFORE ? "before" : "after");
    const captureScreenshots = testInfo.project.name === "desktop-chromium";
    if (captureScreenshots) await fs.mkdir(captureDir, { recursive: true });

    for (const viewport of [
      { width: 1440, height: 1000, name: "1440x1000" },
      { width: 1440, height: 900, name: "1440x900" },
      { width: 820, height: 1180, name: "820x1180" },
      { width: 390, height: 844, name: "390x844" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(reviewUrl, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "ค่ากิจกรรมภาคสนาม", level: 1 })).toBeVisible({ timeout: 20_000 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);

      if (!CAPTURE_BEFORE) {
        await expect(page.getByText("ยอดที่ต้องจ่าย", { exact: true })).toBeVisible();
        await expect(page.getByText("ยอดที่สมาชิกแจ้งโอน", { exact: true })).toBeVisible();
        await expect(page.getByText("ยอดที่ OCR อ่านได้", { exact: false })).toBeVisible();
        const amountFacts = page.locator('dl[aria-label="ยอดตรวจสอบ"]');
        await expect(amountFacts.getByText("440.00", { exact: true })).toBeVisible();
        await expect(amountFacts.getByText("445.00", { exact: true })).toBeVisible();
        const approvalPreview = page.getByText("ยอดที่จะอนุมัติ", { exact: true }).locator("xpath=..");
        await expect(approvalPreview.getByText("440.00", { exact: true })).toBeVisible();
        await expect(page.getByText("ผู้รับโอน (OCR)", { exact: true })).toBeVisible();
        await expect(page.getByText("วันเวลาจากสลิป (OCR)", { exact: true })).toBeVisible();
        await expect(page.getByText("เลขจาก OCR", { exact: true })).toBeVisible();
        await expect(page.getByText("ยอดนี้ต่ำกว่ายอดที่ต้องจ่าย", { exact: false })).toBeVisible();
        await expect(page.getByText("เพิ่มยอดค้างส่วนตัว", { exact: false })).toBeVisible();
        await expect(page.getByText("ยอดที่จะอนุมัติ", { exact: true })).toBeVisible();
        await expect(page.getByText("ข้อมูลช่วยตรวจ (OCR)", { exact: true })).toBeVisible();
        await expect(page.getByRole("link", { name: "เปิดไฟล์ขนาดเต็ม" })).toHaveAttribute("target", "_blank");
        const details = page.getByText("อ่านข้อความ OCR เพิ่มเติม", { exact: true });
        await expect(details).toBeVisible();
        await expect(page.locator("details").filter({ hasText: "อ่านข้อความ OCR เพิ่มเติม" })).not.toHaveAttribute("open");
        if (viewport.width === 1440) {
          await expect(page.getByRole("button", { name: "อนุมัติ", exact: true })).toBeInViewport();
          const recipient = page.getByText("กองทุนกิจกรรมรุ่นทดสอบ", { exact: true });
          await expect(recipient).toBeInViewport();
          const recipientBox = await recipient.boundingBox();
          const approveBox = await page.getByRole("button", { name: "อนุมัติ", exact: true }).boundingBox();
          expect(recipientBox?.y).toBeLessThan(approveBox?.y ?? Number.POSITIVE_INFINITY);
        }
      }

      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(180);
      if (captureScreenshots) {
        await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
        await page.screenshot({ path: path.join(captureDir, `payment-review-${viewport.name}.png`), animations: "disabled" });
        if (viewport.name === "1440x1000") {
          await page.screenshot({ path: path.join(captureDir, "payment-review-full.png"), fullPage: true, animations: "disabled" });
        }
      }
    }

    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(reviewUrl, { waitUntil: "commit" });
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "ค่ากิจกรรมภาคสนาม", level: 1 })).toBeVisible({ timeout: 20_000 });
    if (!CAPTURE_BEFORE) {
      const approveTrigger = page.getByRole("button", { name: "อนุมัติ", exact: true });
      await approveTrigger.click();
      const approveDialog = page.getByRole("dialog");
      await expect(approveDialog).toBeVisible();
      const approveAmount = approveDialog.getByLabel("ยอดที่จ่ายจริง (฿)");
      const editAmount = approveDialog.getByRole("button", { name: "แก้ไขยอดที่จ่ายจริง" });
      await expect(approveAmount).toHaveCount(0);
      await expect(approveDialog.getByRole("heading", { name: "อนุมัติการชำระเงิน" })).toBeFocused();
      await page.keyboard.press("Space");
      await page.keyboard.press("Enter");
      await expect(approveAmount).toHaveCount(0);
      await expect(approveDialog.getByRole("button", { name: "ยืนยันอนุมัติ 440.00 บาท" })).toBeVisible();
      await expect(approveDialog.getByText("ยอดนี้ต่ำกว่ายอดที่ต้องจ่าย", { exact: false })).toContainText("10.00");
      await expect(approveDialog.getByText("เพิ่มยอดค้างส่วนตัว", { exact: false })).toBeVisible();

      for (let index = 0; index < 8; index += 1) {
        await page.keyboard.press("Tab");
        await expect.poll(() => approveDialog.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
      }
      await page.keyboard.press("Shift+Tab");
      await expect.poll(() => approveDialog.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);

      await editAmount.click();
      await expect(approveAmount).toBeFocused();
      await expect(approveAmount).toHaveValue("440");
      await expect(approveDialog.getByRole("button", { name: "ยืนยันอนุมัติ" })).toHaveCount(0);
      await approveAmount.fill("460");
      await expect(approveDialog.getByText("เพิ่มเครดิตคงเหลือ", { exact: false })).toBeVisible();
      await approveAmount.fill("450");
      await expect(approveDialog.getByText("ยอดตรงกับยอดที่ต้องจ่าย", { exact: false })).toBeVisible();
      await approveDialog.getByRole("button", { name: "ยกเลิกการแก้ไข" }).click();
      await expect(approveAmount).toHaveCount(0);
      await expect(approveDialog.getByRole("button", { name: "ยืนยันอนุมัติ 440.00 บาท" })).toBeVisible();
      await expect(approveDialog.getByText("เพิ่มยอดค้างส่วนตัว", { exact: false })).toBeVisible();
      await editAmount.click();
      await approveAmount.fill("470");
      await page.keyboard.press("Escape");
      await expect(approveDialog).toBeHidden();
      await expect(approveTrigger).toBeFocused();
      await approveTrigger.click();
      await expect(approveDialog).toBeVisible();
      await expect(approveAmount).toHaveCount(0);
      await expect(approveDialog.getByRole("button", { name: "ยืนยันอนุมัติ 440.00 บาท" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(approveDialog).toBeHidden();

      await PaymentModel.updateOne({ _id: paymentId }, { $set: { status: "paid", paidAmountSatang: 43000 } });
      await page.goto(reviewUrl, { waitUntil: "commit" });
      await expect(page.getByText("ยอดที่อนุมัติจริง", { exact: true })).toBeVisible({ timeout: 20_000 });
      const approvedAmountRow = page.getByText("ยอดที่อนุมัติจริง", { exact: true }).locator("xpath=..");
      await expect(approvedAmountRow.getByText("430.00", { exact: true })).toBeVisible();
    }

    for (const viewport of [
      { width: 1440, height: 1000, name: "1440x1000" },
      { width: 1440, height: 900, name: "1440x900" },
      { width: 820, height: 1180, name: "820x1180" },
      { width: 390, height: 844, name: "390x844" },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(memberUrl, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: memberName, level: 1 })).toBeVisible({ timeout: 20_000 });
      if (!CAPTURE_BEFORE) {
        await expect(page.getByRole("heading", { name: "ยอดค้างส่วนตัว 150.00 บาท", exact: true })).toBeVisible();
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(180);
      if (captureScreenshots) {
        await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
        await page.screenshot({ path: path.join(captureDir, `member-balance-${viewport.name}.png`), animations: "disabled" });
        if (viewport.name === "1440x1000") {
          await page.screenshot({ path: path.join(captureDir, "member-balance-full.png"), fullPage: true, animations: "disabled" });
        }
      }
    }

    if (!CAPTURE_BEFORE) {
      await UserModel.updateOne({ email: memberEmail }, { $set: { balanceSatang: 15000 } });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(memberUrl, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "เครดิตคงเหลือ 150.00 บาท", exact: true })).toBeVisible({ timeout: 20_000 });

      await UserModel.updateOne({ email: memberEmail }, { $set: { balanceSatang: 0 } });
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "ไม่มีเครดิตหรือยอดค้าง", exact: true })).toBeVisible({ timeout: 20_000 });
    }
  } finally {
    if (paymentId) await PaymentModel.deleteMany({ _id: paymentId });
    if (slipId) await SlipSubmissionModel.deleteMany({ _id: slipId });
    if (collectionId) await CollectionModel.deleteMany({ _id: collectionId });
    if (slipFileId) await deleteSlipFile(slipFileId);
    await MemberBalanceLedgerModel.deleteMany({ groupId });
    await deleteMockUser(memberEmail);
    await deleteMockUser(adminEmail);
    await deleteStudentRecord(studentId);
  }
});
