import { GridFSBucket } from "mongodb";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AuditLogModel, TreasuryEntryModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test.describe("QA: treasury receipt API cohort boundary", () => {
  test("an active member of another cohort cannot fetch a receipt or probe an invalid receipt ID", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(120_000);
    const ownerCohort = await createRandomTestCohort();
    const otherCohort = await createRandomTestCohort();
    const ownerEmail = `e2e-receipt-owner-${randomUUID()}@ubu.ac.th`;
    const otherMemberEmail = `e2e-receipt-other-${randomUUID()}@ubu.ac.th`;
    const title = `ใบเสร็จ cohort scope ${randomUUID()}`;
    const otherContext = await browser.newContext();
    let entryId: mongoose.Types.ObjectId | null = null;
    let receiptFileId: mongoose.Types.ObjectId | null = null;

    try {
      await loginAs(context, {
        email: ownerEmail,
        name: "E2E Receipt Owner",
        isGroupAdmin: true,
        cohortCode: ownerCohort.cohortCode,
        status: "active",
      });
      await page.goto(`/admin/${ownerCohort.cohortCode}/balance`);
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();

      await page.getByRole("button", { name: "เพิ่มรายจ่าย" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("ชื่อรายการ").fill(title);
      await dialog.getByLabel("จำนวนเงิน (฿)").fill("42.00");
      await dialog.getByLabel("ใบเสร็จ (ถ้ามี)").setInputFiles({
        name: "receipt.png",
        mimeType: "image/png",
        buffer: PNG_BYTES,
      });
      await dialog.getByRole("button", { name: "เพิ่มรายจ่าย" }).click();
      await expect(dialog).toBeHidden();

      await expect.poll(async () => {
        const found = await TreasuryEntryModel.findOne({
          groupId: new mongoose.Types.ObjectId(ownerCohort.groupId),
          title,
        }).select("_id receiptFileId").lean();
        if (found?._id && found.receiptFileId) {
          entryId = found._id;
          receiptFileId = found.receiptFileId;
          return String(found._id);
        }
        return null;
      }).not.toBeNull();

      const receiptUrl = `/api/treasury/entries/${entryId}/receipt`;
      const ownerResponse = await context.request.get(receiptUrl);
      expect(ownerResponse.status()).toBe(200);
      expect(ownerResponse.headers()["content-type"]).toContain("image/png");

      await loginAs(otherContext, {
        email: otherMemberEmail,
        name: "E2E Other Cohort Member",
        cohortCode: otherCohort.cohortCode,
        status: "active",
      });
      const crossCohortResponse = await otherContext.request.get(receiptUrl, { maxRedirects: 0 });
      expect(crossCohortResponse.status()).toBe(404);
      expect(crossCohortResponse.headers()["content-type"] ?? "").not.toContain("image/");

      const invalidIdResponse = await otherContext.request.get(
        "/api/treasury/entries/not-an-object-id/receipt",
        { maxRedirects: 0 },
      );
      expect(invalidIdResponse.status()).toBe(404);
      expect(invalidIdResponse.headers()["content-type"] ?? "").not.toContain("image/");
    } finally {
      await otherContext.close();
      try {
        if (entryId) {
          const db = (await connectE2eDb()).connection.db;
          try {
            if (receiptFileId && db) {
              await new GridFSBucket(db, { bucketName: "receipts" }).delete(receiptFileId);
            }
          } finally {
            await AuditLogModel.deleteMany({
              action: "entry_created",
              entityType: "TreasuryEntry",
              entityId: String(entryId),
              groupId: new mongoose.Types.ObjectId(ownerCohort.groupId),
            });
            await TreasuryEntryModel.deleteOne({
              _id: entryId,
              groupId: new mongoose.Types.ObjectId(ownerCohort.groupId),
            });
          }
        }
      } finally {
        await Promise.all([deleteMockUser(ownerEmail), deleteMockUser(otherMemberEmail)]);
      }
    }
  });
});
