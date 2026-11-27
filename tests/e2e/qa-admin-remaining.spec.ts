import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import mongoose from "mongoose";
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
  TreasuryEntryModel,
  UserModel,
} from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";

registerTestCohortReservationCleanup();

const SLIP_FIXTURE = path.resolve(__dirname, "../../public/icons/favicon-32.png");
const AMOUNT_SATANG = 10_000;
const TREASURY_VALIDATION_ERROR = "จำนวนเงินต้องเป็นตัวเลขมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง";

type FixturePaymentInput = {
  name: string;
  submittedPaidAmountSatang: number | null;
  status?: "pending_review" | "unpaid";
};

type AdminFixture = {
  cohortCode: string;
  groupId: mongoose.Types.ObjectId;
  collectionId: mongoose.Types.ObjectId;
  paymentIds: mongoose.Types.ObjectId[];
  slipIds: mongoose.Types.ObjectId[];
  slipFileIds: mongoose.Types.ObjectId[];
  studentIds: string[];
  studentRecordIds: string[];
  memberEmails: string[];
  title: string;
};

async function createAdminFixture(inputs: FixturePaymentInput[], titlePrefix: string): Promise<AdminFixture> {
  const token = randomUUID();
  const { cohortCode, groupId: groupIdText } = await createRandomTestCohort();
  const groupId = new mongoose.Types.ObjectId(groupIdText);
  const title = `${titlePrefix} ${token}`;
  const studentIds: string[] = [];
  const studentRecordIds: string[] = [];
  const memberEmails: string[] = [];
  const memberSnapshot: Array<{
    userId: mongoose.Types.ObjectId;
    studentRecordId: mongoose.Types.ObjectId;
    studentId: string;
    name: string;
  }> = [];

  for (const [index, input] of inputs.entries()) {
    const studentId = randomTestStudentId(cohortCode);
    const fullName = `${input.name} ${token.slice(0, 8)}`;
    const memberEmail = `e2e-qa-remaining-member-${index}-${token}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName });
    await createActiveLinkedMember({ email: memberEmail, name: fullName, studentRecordId });
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    if (!member) throw new Error(`Could not create fixture member ${memberEmail}`);

    studentIds.push(studentId);
    studentRecordIds.push(studentRecordId);
    memberEmails.push(memberEmail);
    memberSnapshot.push({
      userId: member._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      studentId,
      name: fullName,
    });
  }

  const collectionId = new mongoose.Types.ObjectId();
  await CollectionModel.create({
    _id: collectionId,
    groupId,
    type: "urgent",
    title,
    reason: "การทดสอบ E2E รายการที่เหลือ",
    amountPerMemberSatang: AMOUNT_SATANG,
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    status: "active",
    memberSnapshot,
  });

  const paymentIds: mongoose.Types.ObjectId[] = [];
  const slipIds: mongoose.Types.ObjectId[] = [];
  const slipFileIds: mongoose.Types.ObjectId[] = [];
  const slipBytes = await readFile(SLIP_FIXTURE);
  for (const [index, input] of inputs.entries()) {
    const paymentId = new mongoose.Types.ObjectId();
    const slipId = input.submittedPaidAmountSatang == null ? null : new mongoose.Types.ObjectId();
    const slipFileId = slipId
      ? await uploadSlipFile(slipBytes, `qa-remaining-${token}-${index}.png`, "image/png")
      : null;

    await PaymentModel.create({
      _id: paymentId,
      groupId,
      collectionId,
      userId: memberSnapshot[index].userId,
      studentRecordId: memberSnapshot[index].studentRecordId,
      originalAmountSatang: AMOUNT_SATANG,
      netAmountDueSatang: AMOUNT_SATANG,
      status: input.status ?? (slipId ? "pending_review" : "unpaid"),
      activeSlipSubmissionId: slipId,
    });

    if (slipId && slipFileId) {
      await SlipSubmissionModel.create({
        _id: slipId,
        groupId,
        paymentId,
        userId: memberSnapshot[index].userId,
        gridfsFileId: slipFileId,
        fileHash: `qa-remaining-${token}-${index}`,
        mimeType: "image/png",
        fileSize: slipBytes.byteLength,
        submittedPaidAmountSatang: input.submittedPaidAmountSatang,
        ocrExtractedAmountSatang: input.submittedPaidAmountSatang,
        qrTransaction: { bankCode: "004", referenceId: String(slipId) },
        ocrExtractedReceiverText: "กองทุนทดสอบ KebNgein",
        memberNote: "สลิปสำหรับการทดสอบ E2E เท่านั้น",
      });
      slipIds.push(slipId);
      slipFileIds.push(slipFileId);
    }
    paymentIds.push(paymentId);
  }

  return {
    cohortCode,
    groupId,
    collectionId,
    paymentIds,
    slipIds,
    slipFileIds,
    studentIds,
    studentRecordIds,
    memberEmails,
    title,
  };
}

async function cleanupAdminFixture(fixture: AdminFixture): Promise<void> {
  await connectE2eDb();
  await NotificationJobModel.deleteMany({ groupId: fixture.groupId });
  await AuditLogModel.deleteMany({ groupId: fixture.groupId });
  await SlipSubmissionModel.deleteMany({ _id: { $in: fixture.slipIds } });
  await PaymentModel.deleteMany({ _id: { $in: fixture.paymentIds } });
  await CollectionModel.deleteOne({ _id: fixture.collectionId, groupId: fixture.groupId });
  for (const fileId of fixture.slipFileIds) await deleteSlipFile(fileId).catch(() => undefined);
  for (const email of fixture.memberEmails) await deleteMockUser(email);
  for (const studentId of fixture.studentIds) await deleteStudentRecord(studentId);
  await CohortGroupModel.deleteOne({ _id: fixture.groupId });
}

async function paymentCheckbox(page: Page, memberName: string): Promise<Locator> {
  const mobileRow = page
    .getByRole("list", { name: "รายการชำระเงิน" })
    .getByRole("listitem")
    .filter({ hasText: memberName });
  if (await mobileRow.isVisible()) return mobileRow.getByRole("checkbox");
  return page.getByRole("row").filter({ hasText: memberName }).getByRole("checkbox");
}

function treasuryEntry(page: Page, title: string): Locator {
  return page.locator('[data-testid="treasury-entry"]:visible').filter({ hasText: title });
}

test.describe("QA remaining cohort-admin interactions", () => {
  test("exports the selected collection columns and records the export audit", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createAdminFixture(
      [{ name: "สมาชิกส่งออก", submittedPaidAmountSatang: AMOUNT_SATANG, status: "pending_review" }],
      "E2E QA ส่งออก CSV",
    );
    const adminEmail = `e2e-qa-remaining-export-admin-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบส่งออก",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${fixture.cohortCode}/collections/${fixture.collectionId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.getByRole("button", { name: "ส่งออก CSV" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "เลือกคอลัมน์ที่ต้องการส่งออก" })).toBeVisible();

      const studentIdCheckbox = dialog.locator("label").filter({ hasText: "รหัสนักศึกษา" }).getByRole("checkbox");
      const memberNoteCheckbox = dialog.locator("label").filter({ hasText: "หมายเหตุจากสมาชิก" }).getByRole("checkbox");
      await expect(studentIdCheckbox).toHaveAttribute("aria-checked", "true");
      await expect(memberNoteCheckbox).toHaveAttribute("aria-checked", "false");
      await memberNoteCheckbox.click();
      await studentIdCheckbox.click();

      const downloadLink = dialog.getByRole("link", { name: "ดาวน์โหลด CSV" });
      await expect(downloadLink).toBeVisible();
      await expect(dialog.getByRole("button", { name: "ดาวน์โหลด CSV" })).toHaveCount(0);
      const exportHref = await downloadLink.getAttribute("href");
      expect(exportHref).toContain("memberNote");
      expect(exportHref).not.toContain("studentId");

      for (const checkbox of await dialog.getByRole("checkbox").all()) {
        if ((await checkbox.getAttribute("aria-checked")) === "true") await checkbox.click();
      }
      const disabledDownload = dialog.locator("a").filter({ hasText: "ดาวน์โหลด CSV" });
      await expect(disabledDownload).toHaveAttribute("aria-disabled", "true");
      await expect(disabledDownload).toHaveAttribute("tabindex", "-1");
      await expect(disabledDownload).not.toHaveAttribute("href");
      await expect(dialog.getByRole("link", { name: "ดาวน์โหลด CSV" })).toHaveCount(0);

      await memberNoteCheckbox.click();
      await expect(dialog.getByRole("link", { name: "ดาวน์โหลด CSV" })).toBeVisible();

      const [download] = await Promise.all([
        page.waitForEvent("download"),
        dialog.getByRole("link", { name: "ดาวน์โหลด CSV" }).click(),
      ]);
      const downloadPath = await download.path();
      expect(downloadPath).toBeTruthy();
      const csv = await readFile(downloadPath!, "utf8");
      expect(csv.charCodeAt(0)).toBe(0xfeff);
      expect(csv).toContain("หมายเหตุจากสมาชิก");
      expect(csv).not.toContain("รหัสนักศึกษา");
      expect(csv).toContain("สลิปสำหรับการทดสอบ E2E เท่านั้น");

      await expect.poll(async () =>
        AuditLogModel.countDocuments({
          groupId: fixture.groupId,
          action: "payments_exported",
          entityId: fixture.collectionId,
        }),
      ).toBe(1);
    } finally {
      await cleanupAdminFixture(fixture);
      await deleteMockUser(adminEmail);
    }
  });

  test("confirms a manual resend, queues it, and blocks resend after cancellation", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createAdminFixture(
      [{ name: "สมาชิกส่งซ้ำ", submittedPaidAmountSatang: null, status: "unpaid" }],
      "E2E QA ส่งแจ้งเตือนซ้ำ",
    );
    const adminEmail = `e2e-qa-remaining-resend-admin-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบส่งซ้ำ",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${fixture.cohortCode}/payments/${fixture.paymentIds[0]}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.getByRole("button", { name: "ส่งอีเมลแจ้งเตือนอีกครั้ง" }).click();
      const resendDialog = page.getByRole("alertdialog");
      await expect(resendDialog).toContainText("ระบบจะเพิ่มแจ้งเตือนรายการเก็บเงินนี้เข้าคิว");
      await resendDialog.getByRole("button", { name: "ยกเลิก" }).click();
      await expect(resendDialog).toBeHidden();

      await page.getByRole("button", { name: "ส่งอีเมลแจ้งเตือนอีกครั้ง" }).click();
      const responsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${fixture.cohortCode}/payments/${fixture.paymentIds[0]}/resend-notice`),
      );
      await page.getByRole("alertdialog").getByRole("button", { name: "ยืนยันส่งซ้ำ" }).click();
      const response = await responsePromise;
      expect(response.status()).toBe(200);
      await expect(page.getByText("เพิ่มอีเมลแจ้งเตือนเข้าคิวแล้ว", { exact: true })).toBeVisible();
      await expect.poll(async () =>
        NotificationJobModel.countDocuments({
          groupId: fixture.groupId,
          paymentId: fixture.paymentIds[0],
          type: "manual_resend",
        }),
      ).toBe(1);

      await CollectionModel.updateOne(
        { _id: fixture.collectionId, groupId: fixture.groupId },
        { $set: { status: "cancelled" } },
      );
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByText("รายการนี้ยกเลิกแล้ว จึงอนุมัติ ปฏิเสธ หรือส่งแจ้งเตือนซ้ำไม่ได้", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "ส่งอีเมลแจ้งเตือนอีกครั้ง" })).toHaveCount(0);

      const blockedResponse = await context.request.post(
        `/api/admin/${fixture.cohortCode}/payments/${fixture.paymentIds[0]}/resend-notice`,
      );
      expect(blockedResponse.status()).toBe(409);
      expect((await blockedResponse.json()).error).toBe("รายการนี้ถูกยกเลิกแล้ว ไม่สามารถส่งอีเมลแจ้งเตือนได้");
      await expect.poll(async () =>
        NotificationJobModel.countDocuments({
          groupId: fixture.groupId,
          paymentId: fixture.paymentIds[0],
          type: "manual_resend",
        }),
      ).toBe(1);
    } finally {
      await cleanupAdminFixture(fixture);
      await deleteMockUser(adminEmail);
    }
  });

  test("selects only exact payment amounts for bulk approval and preserves mismatches", async ({ page, context }) => {
    test.setTimeout(120_000);
    const fixture = await createAdminFixture(
      [
        { name: "สมาชิกยอดตรง", submittedPaidAmountSatang: AMOUNT_SATANG },
        { name: "สมาชิกยอดไม่ตรง", submittedPaidAmountSatang: AMOUNT_SATANG - 1_000 },
      ],
      "E2E QA อนุมัติหลายรายการ",
    );
    const adminEmail = `e2e-qa-remaining-bulk-admin-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบอนุมัติหลายรายการ",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });
      await page.goto(
        `/admin/${fixture.cohortCode}/payments?collectionId=${fixture.collectionId}&status=pending_review`,
        { waitUntil: "commit" },
      );
      await expect(page.getByRole("heading", { name: "ตรวจสอบสลิป", level: 1 })).toBeVisible({ timeout: 20_000 });

      const exactCheckbox = await paymentCheckbox(page, "สมาชิกยอดตรง");
      const mismatchCheckbox = await paymentCheckbox(page, "สมาชิกยอดไม่ตรง");
      await expect(exactCheckbox).toBeEnabled();
      await expect(mismatchCheckbox).toBeDisabled();
      await expect(page.getByRole("button", { name: "อนุมัติที่เลือก" })).toBeDisabled();

      const invalidSelection = await context.request.post(`/api/admin/${fixture.cohortCode}/payments/bulk-approve`, {
        data: { paymentIds: [], slipSubmissionIds: {} },
      });
      expect(invalidSelection.status()).toBe(400);
      expect((await invalidSelection.json()).error).toBe("กรุณาเลือกรายการที่ต้องการอนุมัติ");

      await page.getByRole("button", { name: /เลือกยอดตรงทั้งหมด \(1\)/ }).click();
      await expect(exactCheckbox).toHaveAttribute("aria-checked", "true");
      await expect(page.getByRole("button", { name: "อนุมัติที่เลือก" })).toBeEnabled();
      await page.getByRole("button", { name: "อนุมัติที่เลือก" }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation).toContainText("อนุมัติสลิป 1 รายการ?");
      await confirmation.getByRole("button", { name: "กลับไปตรวจสอบ" }).click();
      await expect(confirmation).toBeHidden();
      await expect(exactCheckbox).toHaveAttribute("aria-checked", "true");

      await page.getByRole("button", { name: "อนุมัติที่เลือก" }).click();
      const approveResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${fixture.cohortCode}/payments/bulk-approve`),
      );
      await page.getByRole("alertdialog").getByRole("button", { name: "อนุมัติ 1 รายการ" }).click();
      const approveResponse = await approveResponsePromise;
      expect(approveResponse.status()).toBe(200);
      expect((await approveResponse.json()).results).toEqual([{ paymentId: String(fixture.paymentIds[0]), ok: true }]);
      await expect(page.getByText("อนุมัติแล้ว 1 รายการ", { exact: true })).toBeVisible({ timeout: 20_000 });

      await expect.poll(async () => {
        const payments = await PaymentModel.find({ _id: { $in: fixture.paymentIds } }).lean();
        const statusById = new Map(payments.map((payment) => [String(payment._id), payment.status]));
        return fixture.paymentIds.map((paymentId) => statusById.get(String(paymentId)));
      }).toEqual(["paid", "pending_review"]);
      await expect(mismatchCheckbox).toBeDisabled();
    } finally {
      await cleanupAdminFixture(fixture);
      await deleteMockUser(adminEmail);
    }
  });

  test("keeps an over-limit treasury amount in the form, then recovers with a valid amount", async ({ page, context }) => {
    test.setTimeout(120_000);
    const { cohortCode, groupId } = await createRandomTestCohort();
    const adminEmail = `e2e-qa-remaining-treasury-admin-${randomUUID()}@ubu.ac.th`;
    const title = `E2E QA ตรวจยอดกองกลาง ${randomUUID()}`;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "ผู้ดูแลทดสอบยอดกองกลาง",
        isGroupAdmin: true,
        cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${cohortCode}/balance`, { waitUntil: "commit" });
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible({ timeout: 20_000 });

      await page.getByRole("button", { name: "เพิ่มรายรับ" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("ชื่อรายการ").fill(title);
      await dialog.getByLabel("จำนวนเงิน (฿)").fill("1000000.01");
      const invalidResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohortCode}/treasury/entries`),
      );
      await dialog.getByRole("button", { name: "เพิ่มรายรับ" }).click();
      const invalidResponse = await invalidResponsePromise;
      expect(invalidResponse.status()).toBe(400);
      expect((await invalidResponse.json()).error).toBe(TREASURY_VALIDATION_ERROR);
      await expect(page.getByText(TREASURY_VALIDATION_ERROR, { exact: true })).toBeVisible();
      await expect(dialog).toBeVisible();
      expect(await TreasuryEntryModel.findOne({ groupId, title }).lean()).toBeNull();

      await dialog.getByLabel("จำนวนเงิน (฿)").fill("1.00");
      const createResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohortCode}/treasury/entries`),
      );
      await dialog.getByRole("button", { name: "เพิ่มรายรับ" }).click();
      const createResponse = await createResponsePromise;
      expect(createResponse.status()).toBe(201);
      await expect(dialog).toBeHidden();
      await expect(treasuryEntry(page, title)).toContainText("+฿1.00");
      expect(await TreasuryEntryModel.findOne({ groupId, title }).lean()).not.toBeNull();
    } finally {
      await connectE2eDb();
      await TreasuryEntryModel.deleteMany({ groupId, title });
      await deleteMockUser(adminEmail);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });
});
