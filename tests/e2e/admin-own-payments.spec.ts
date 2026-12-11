import { expect, test } from "@playwright/test";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { CohortGroupModel, CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { deleteMockUser } from "./helpers/billing";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test("an admin who owes money can get from the admin pages to their own bills and back", async ({ page, context }) => {
  const cohort = await createRandomTestCohort();
  const email = `e2e-admin-own-${randomUUID()}@ubu.ac.th`;
  const groupId = new mongoose.Types.ObjectId(cohort.groupId);
  const title = `E2E admin bill ${randomUUID().slice(0, 8)}`;

  try {
    await loginAs(context, { email, name: "E2E Own Admin", status: "active", isGroupAdmin: true, cohortCode: cohort.cohortCode, groupId: cohort.groupId });
    await connectE2eDb();
    const admin = await UserModel.findOne({ email }).lean();

    // Nothing owed: the link is there, the notice is not.
    await page.goto(`/admin/${cohort.cohortCode}`);
    await expect(page.getByRole("link", { name: "รายการของฉัน" })).toBeVisible();
    await expect(page.getByText(/รายการค้างจ่าย$/)).toHaveCount(0);

    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title,
      amountPerMemberSatang: 10_000,
      dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [{ userId: admin!._id, studentRecordId: admin!.studentRecordId, studentId: "00000000000", name: "E2E Own Admin" }],
    });
    await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: admin!._id,
      studentRecordId: admin!.studentRecordId,
      originalAmountSatang: 10_000,
      netAmountDueSatang: 10_000,
      status: "unpaid",
    });

    await page.reload();
    await expect(page.getByText("คุณมี 1 รายการค้างจ่าย", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "ไปจ่ายเงิน" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("link").filter({ hasText: title })).toBeVisible();

    await page.getByRole("navigation", { name: "เมนูสมาชิก" }).getByRole("link", { name: "หน้าแอดมิน" }).click();
    await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}$`));
  } finally {
    await connectE2eDb();
    await PaymentModel.deleteMany({ groupId });
    await CollectionModel.deleteMany({ groupId });
    await deleteMockUser(email);
    await CohortGroupModel.deleteOne({ _id: groupId });
  }
});
