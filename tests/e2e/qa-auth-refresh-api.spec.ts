import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test.describe("QA: auth refresh endpoint", () => {
  test("refreshes a stale pending member session and follows to the member dashboard", async ({ page, context }) => {
    test.setTimeout(60_000);

    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const email = `e2e-qa-auth-refresh-${randomUUID()}@ubu.ac.th`;
    const cohortId = new mongoose.Types.ObjectId(cohort.groupId);

    try {
      const studentRecordId = await createAvailableStudentRecord({
        studentId,
        fullName: "E2E Auth Refresh Member",
      });
      const userId = await loginAs(context, {
        email,
        name: "E2E Auth Refresh Member",
        status: "pending",
        studentRecordId,
        cohortCode: cohort.cohortCode,
      });

      // loginAs has already refreshed the pending claims. Change only the live
      // database record so the browser still holds a stale pending JWT.
      await connectE2eDb();
      await UserModel.updateOne(
        { _id: userId, isMockUser: true },
        { $set: { status: "active" } },
      );

      await page.goto("/api/auth/refresh", { waitUntil: "commit" });
      await expect(page).toHaveURL(/\/dashboard\/?$/);
      await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();
    } finally {
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
      await connectE2eDb();
      await CohortGroupModel.deleteOne({ _id: cohortId });
    }
  });

  test("refreshes an anonymous session to the sign-in gate", async ({ page }) => {
    const response = await page.goto("/api/auth/refresh", { waitUntil: "commit" });

    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "KebNgein เก็บเงิน", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "เข้าสู่ระบบด้วย Google", exact: true })).toBeVisible();
  });
});
