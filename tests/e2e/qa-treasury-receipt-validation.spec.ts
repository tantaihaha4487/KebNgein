import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { validationSlipUploadMessages } from "@/i18n/messages/th/errors/validation";
import {
  CohortGroupModel,
  TreasuryEntryModel,
} from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const INVALID_RECEIPT_ERROR = validationSlipUploadMessages.pendingError;
const OVERSIZED_RECEIPT_ERROR = "ไฟล์ใหญ่เกิน 4 MB กรุณาเลือกรูปที่เล็กกว่านี้";

async function deleteTreasuryReceiptFixture(groupId: string, email: string, title: string): Promise<void> {
  await connectE2eDb();
  await TreasuryEntryModel.deleteMany({ groupId, title });
  await deleteMockUser(email);
  await CohortGroupModel.deleteOne({ _id: groupId });
}

async function openIncomeDialog(page: import("@playwright/test").Page, cohortCode: string, title: string) {
  await page.goto(`/admin/${cohortCode}/balance`);
  await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "เพิ่มรายรับ" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("ชื่อรายการ").fill(title);
  await dialog.getByLabel("จำนวนเงิน (฿)").fill("10.00");
  return dialog;
}

test.describe("QA: treasury receipt upload validation", () => {
  test("rejects an invalid MIME receipt in the add-income dialog without creating an entry", async ({ page, context }) => {
    test.setTimeout(90_000);
    const cohort = await createRandomTestCohort();
    const email = `e2e-treasury-invalid-mime-${randomUUID()}@ubu.ac.th`;
    const title = `E2E invalid receipt MIME ${randomUUID()}`;

    try {
      await loginAs(context, {
        email,
        name: "E2E Treasury Receipt Validation",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      const dialog = await openIncomeDialog(page, cohort.cohortCode, title);
      const receiptInput = dialog.getByLabel("ใบเสร็จ (ถ้ามี)");
      await receiptInput.setInputFiles({
        name: "receipt.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("this is not an image receipt", "utf8"),
      });
      await expect(dialog.getByText("receipt.txt", { exact: true })).toBeVisible();

      const responsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST" &&
        response.url().endsWith(`/api/admin/${cohort.cohortCode}/treasury/entries`),
      );
      await dialog.getByRole("button", { name: "เพิ่มรายรับ" }).click();
      const response = await responsePromise;
      expect(response.status()).toBe(400);
      expect((await response.json()).error).toBe(INVALID_RECEIPT_ERROR);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: INVALID_RECEIPT_ERROR }).last()).toBeVisible();
      await expect(dialog).toBeVisible();
      await expect.poll(() => TreasuryEntryModel.countDocuments({ groupId: cohort.groupId, title })).toBe(0);
    } finally {
      await deleteTreasuryReceiptFixture(cohort.groupId, email, title);
    }
  });

  test("rejects an oversized receipt at file selection without creating an entry", async ({ page, context }) => {
    test.setTimeout(90_000);
    const cohort = await createRandomTestCohort();
    const email = `e2e-treasury-oversized-receipt-${randomUUID()}@ubu.ac.th`;
    const title = `E2E oversized receipt ${randomUUID()}`;

    try {
      await loginAs(context, {
        email,
        name: "E2E Treasury Receipt Validation",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      const dialog = await openIncomeDialog(page, cohort.cohortCode, title);
      const receiptInput = dialog.getByLabel("ใบเสร็จ (ถ้ามี)");
      await receiptInput.setInputFiles({
        name: "oversized-receipt.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.alloc(4 * 1024 * 1024 + 1, 0x41),
      });

      await expect(page.locator("[data-sonner-toast]").filter({ hasText: OVERSIZED_RECEIPT_ERROR }).last()).toBeVisible();
      await expect(dialog.getByText("oversized-receipt.jpg", { exact: true })).toHaveCount(0);
      await expect(receiptInput).toHaveValue("");
      await expect(dialog).toBeVisible();
      expect(await TreasuryEntryModel.countDocuments({ groupId: cohort.groupId, title })).toBe(0);
    } finally {
      await deleteTreasuryReceiptFixture(cohort.groupId, email, title);
    }
  });
});
