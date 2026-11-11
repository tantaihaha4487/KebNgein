import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

const statusTransitions = [
  {
    status: "rejected" as const,
    path: "/onboarding/rejected",
    heading: "คำขอไม่ผ่าน",
  },
  {
    status: "disabled" as const,
    path: "/onboarding/disabled",
    heading: "บัญชีถูกปิดใช้งาน",
  },
] as const;

test.describe("QA: auth refresh status transitions", () => {
  for (const transition of statusTransitions) {
    test(`refreshes a stale pending session when the database status changes to ${transition.status}`, async ({
      page,
      context,
    }) => {
      test.setTimeout(60_000);

      const cohort = await createRandomTestCohort();
      const email = `e2e-qa-auth-refresh-${transition.status}-${randomUUID()}@ubu.ac.th`;

      try {
        const userId = await loginAs(context, {
          email,
          name: `E2E Auth Refresh ${transition.status}`,
          status: "pending",
          cohortCode: cohort.cohortCode,
        });

        // loginAs has already minted a pending JWT. Change only this isolated
        // mock user so /api/auth/refresh must re-read the current DB status.
        await connectE2eDb();
        const update = await UserModel.updateOne(
          { _id: userId, email, isMockUser: true, status: "pending" },
          { $set: { status: transition.status } },
        );
        expect(update.matchedCount).toBe(1);

        await page.goto("/api/auth/refresh", { waitUntil: "commit" });
        await expect(page).toHaveURL(new RegExp(`${transition.path}/?$`));
        await expect(page.getByRole("heading", { name: transition.heading, level: 1 })).toBeVisible();

        if (transition.status === "rejected") {
          await expect(page.getByLabel("รหัสนักศึกษา")).toBeVisible();
          await expect(page.getByRole("button", { name: "ส่งอีกครั้ง" })).toBeVisible();
        } else {
          await expect(page.getByText("ติดต่อแอดมินรุ่น หรือเปลี่ยนบัญชี Google", { exact: true })).toBeVisible();
          await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();
        }
      } finally {
        await deleteMockUser(email);
        await connectE2eDb();
        await CohortGroupModel.deleteOne({ _id: cohort.groupId, cohortCode: cohort.cohortCode });
      }
    });
  }
});
