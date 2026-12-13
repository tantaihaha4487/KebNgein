import { expect, test } from "@playwright/test";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import { CohortGroupModel, CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { deleteMockUser } from "./helpers/billing";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";

registerTestCohortReservationCleanup();

for (const role of ["group", "super"] as const) {
  test(`a ${role} admin can get to their own bills and back`, async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const email = `e2e-admin-own-${randomUUID()}@ubu.ac.th`;
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const adminPath = role === "super" ? "/admin" : `/admin/${cohort.cohortCode}`;
    const name = "E2E Own Admin";
    const studentId = randomTestStudentId(cohort.cohortCode);
    const title = `E2E admin bill ${randomUUID().slice(0, 8)}`;

    try {
      const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: name });
      await loginAs(context, {
        email, name, status: "active", studentRecordId,
        isSuperAdmin: role === "super", isGroupAdmin: role === "group",
        cohortCode: cohort.cohortCode, groupId: cohort.groupId,
      });
      await connectE2eDb();
      const admin = await UserModel.findOne({ email }).lean();

      const header = page.getByRole("banner");
      const ownLink = header.getByRole("link", { name: /^รายการของฉัน/ });
      const signOut = header.getByRole("button", { name: "ออกจากระบบ", exact: true });
      const checkNarrowHeader = async () => {
        await expect(ownLink.getByText("ของฉัน", { exact: true })).toBeHidden();
        await expect(ownLink).toBeInViewport({ ratio: 1 });
        await expect(signOut).toBeInViewport({ ratio: 1 });
        await expect.poll(() => page.evaluate(() =>
          document.documentElement.scrollWidth - document.documentElement.clientWidth
        )).toBeLessThanOrEqual(0);
      };

      if (role === "super") await page.setViewportSize({ width: 320, height: 720 });

      // Nothing owed: the link is there, the notice is not.
      await page.goto(adminPath);
      await expect(ownLink).toBeVisible();
      if (role === "super") await checkNarrowHeader();
      await expect(page.getByText(/รายการค้างจ่าย$/)).toHaveCount(0);

      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title,
        amountPerMemberSatang: 10_000,
        dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{ userId: admin!._id, studentRecordId: admin!.studentRecordId, studentId, name }],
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
      if (role === "super") {
        await expect(ownLink).toHaveAccessibleName("รายการของฉัน 1 รายการค้างจ่าย");
        await checkNarrowHeader();
        await page.setViewportSize({ width: 375, height: 720 });
        await expect(ownLink.getByText("ของฉัน", { exact: true })).toBeVisible();
        await expect(signOut).toBeInViewport({ ratio: 1 });
        await page.setViewportSize({ width: 320, height: 720 });
      }
      await page.getByRole("link", { name: "ไปจ่ายเงิน" }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("link").filter({ hasText: title })).toBeVisible();

      if (role === "super") {
        const brand = header.getByRole("link", { name: "KebNgein", exact: true });
        const wordmark = brand.getByText("KebNgein", { exact: true });
        for (const width of [320, 375, 400]) {
          await page.setViewportSize({ width, height: 720 });
          await expect(brand).toHaveAttribute("href", "/dashboard");
          await expect(brand.getByText("฿", { exact: true })).toBeVisible();
          if (width < 400) {
            await expect(wordmark).toBeHidden();
          } else {
            await expect(wordmark).toBeVisible();
            await expect.poll(() => wordmark.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
          }
          await expect(signOut).toBeInViewport({ ratio: 1 });
        }
      }
      await header.getByRole("link", { name: "แอดมิน", exact: true }).click();
      await expect(page).toHaveURL(adminPath);
    } finally {
      await connectE2eDb();
      await PaymentModel.deleteMany({ groupId });
      await CollectionModel.deleteMany({ groupId });
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });
}
