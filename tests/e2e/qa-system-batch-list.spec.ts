import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { CollectionBatchModel, CollectionModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteBatchByTitle, deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("QA: populated system batch list", () => {
  test("uses the empty-state create link, then opens the matching cohort collection from a populated batch", async ({ page, context }) => {
    test.setTimeout(90_000);
    const first = await createRandomTestCohort();
    const second = await createRandomTestCohort();
    const adminEmail = `e2e-system-batch-list-${randomUUID()}@ubu.ac.th`;
    const title = `E2E batch list ${randomUUID()}`;
    const reason = "ตรวจลิงก์จากชุดรายการไปยังรุ่นที่ถูกต้อง";
    const groupIds = [new mongoose.Types.ObjectId(first.groupId), new mongoose.Types.ObjectId(second.groupId)];

    try {
      const adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E System Batch List Admin",
        isSuperAdmin: true,
        cohortCode: first.cohortCode,
        status: "active",
      });

      // The E2E global setup clears this isolated database, and batch-creation specs
      // clean their fixtures. Confirm the empty state before adding our own row.
      await expect(await CollectionBatchModel.countDocuments({})).toBe(0);
      await page.goto("/admin/system/batches");
      const emptyState = page.locator('[data-slot="empty-state"]').filter({ hasText: "ยังไม่มีรายการข้ามรุ่น" });
      await expect(emptyState).toBeVisible();
      const createLink = emptyState.getByRole("link", { name: "สร้างรายการข้ามรุ่น", exact: true });
      await expect(createLink).toHaveAttribute("href", "/admin/system/batches/new");
      await createLink.click();
      await expect(page).toHaveURL(/\/admin\/system\/batches\/new\/?$/);
      await expect(page.getByRole("heading", { name: "สร้างรายการเก็บเงินข้ามรุ่น", exact: true })).toBeVisible();

      await connectE2eDb();
      const batch = await CollectionBatchModel.create({
        title,
        reason,
        amountPerMemberSatang: 12_550,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        groupIds,
        createdBy: new mongoose.Types.ObjectId(adminId),
      });
      const collection = await CollectionModel.create({
        groupId: groupIds[0],
        type: "urgent",
        batchId: batch._id,
        title,
        reason,
        amountPerMemberSatang: 12_550,
        dueDate: batch.dueDate,
        status: "active",
        memberSnapshot: [],
        createdBy: new mongoose.Types.ObjectId(adminId),
      });

      await page.goto("/admin/system/batches");
      const row = page.locator('main tr:visible, main article[data-slot="row-card"]:visible').filter({ hasText: title });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(title);
      await expect(row).toContainText("125.50");
      await expect(row.getByText(new RegExp(`รุ่น ${second.cohortCode} · ยังไม่มีรายการเก็บเงิน`))).toBeVisible();

      const collectionLink = row.getByRole("link", { name: new RegExp(`รุ่น ${first.cohortCode}`) });
      await expect(collectionLink).toHaveAttribute("href", `/admin/${first.cohortCode}/collections/${collection._id}`);
      await collectionLink.click();
      await expect(page).toHaveURL(new RegExp(`/admin/${first.cohortCode}/collections/${collection._id}/?$`));
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    } finally {
      await deleteBatchByTitle(title);
      await deleteMockUser(adminEmail);
      await connectE2eDb();
      await CollectionModel.deleteMany({ groupId: { $in: groupIds }, title });
      await CollectionBatchModel.deleteMany({ title });
    }
  });
});
