import { randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { expect, test } from "@playwright/test";
import { AppSettingsModel, CohortGroupModel } from "@/lib/db/models";
import { APP_SETTINGS_ID } from "@/lib/db/models/app-settings.model";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

/**
 * These tests use malformed disposable database documents to make a real Server
 * Component throw. That exercises Next's actual segment boundary, rather than a
 * test-only route or a client-side error injection. The malformed values are
 * repaired before the test leaves the shared E2E database.
 */
test.describe("QA: error boundary recovery controls", () => {
  test.describe.configure({ mode: "serial" });

  test("global boundary renders for a member page failure and its retry stays on the page", async ({ page, context }) => {
    test.setTimeout(90_000);

    const fixture = await createRandomTestCohort();
    const email = `e2e-qa-global-error-${randomUUID()}@ubu.ac.th`;
    const cohortId = new Types.ObjectId(fixture.groupId);
    const original = await CohortGroupModel.findById(cohortId, { settings: 1 }).lean();
    if (!original?.settings) throw new Error("Global error boundary fixture is missing cohort settings");

    try {
      await loginAs(context, {
        email,
        name: "E2E Global Error Boundary Member",
        isGroupAdmin: true,
        cohortCode: fixture.cohortCode,
        groupId: fixture.groupId,
        status: "active",
      });

      // Member balance reads cohort settings on the server. Removing the settings
      // object makes getCohortSettings throw before the page can render.
      await CohortGroupModel.updateOne({ _id: cohortId }, { $unset: { settings: 1 } });
      await page.goto("/balance", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "เกิดข้อผิดพลาด", level: 1 })).toBeVisible();
      await expect(page.getByRole("button", { name: "ลองใหม่อีกครั้ง", exact: true })).toBeVisible();

      // The app intentionally uses reset(), which clears and retries the current
      // boundary state without leaving the failed route. Keep the failure present
      // so this assertion proves the control was exercised, not a hidden redirect.
      await page.getByRole("button", { name: "ลองใหม่อีกครั้ง", exact: true }).click();
      await expect(page).toHaveURL(/\/balance\/?$/);
      await expect(page.getByRole("heading", { name: "เกิดข้อผิดพลาด", level: 1 })).toBeVisible();

      await CohortGroupModel.updateOne({ _id: cohortId }, { $set: { settings: original.settings } });
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();
    } finally {
      await CohortGroupModel.updateOne({ _id: cohortId }, { $set: { settings: original.settings } });
      await deleteMockUser(email);
      await CohortGroupModel.deleteOne({ _id: cohortId });
    }
  });

  test("cohort boundary exposes retry and overview navigation for a failed cohort page", async ({ page, context }) => {
    test.setTimeout(90_000);

    const fixture = await createRandomTestCohort();
    const email = `e2e-qa-cohort-error-${randomUUID()}@ubu.ac.th`;
    const cohortId = new Types.ObjectId(fixture.groupId);
    const original = await CohortGroupModel.findById(cohortId, { settings: 1 }).lean();
    if (!original?.settings) throw new Error("Cohort error boundary fixture is missing cohort settings");

    try {
      await loginAs(context, {
        email,
        name: "E2E Cohort Error Boundary Admin",
        isSuperAdmin: true,
        cohortCode: fixture.cohortCode,
        status: "active",
      });

      await CohortGroupModel.updateOne({ _id: cohortId }, { $unset: { settings: 1 } });
      await page.goto(`/admin/${fixture.cohortCode}/settings`, { waitUntil: "commit" });
      const errorTitle = page.locator('[data-slot="alert-title"]');
      await expect(errorTitle).toHaveText("โหลดหน้ารุ่นไม่สำเร็จ");
      await expect(page.getByRole("button", { name: "ลองอีกครั้ง", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "กลับภาพรวมทุกรุ่น", exact: true })).toHaveAttribute("href", "/admin");

      await page.getByRole("button", { name: "ลองอีกครั้ง", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${fixture.cohortCode}/settings/?$`));
      await expect(errorTitle).toHaveText("โหลดหน้ารุ่นไม่สำเร็จ");

      await CohortGroupModel.updateOne({ _id: cohortId }, { $set: { settings: original.settings } });
      await page.getByRole("link", { name: "กลับภาพรวมทุกรุ่น", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/?$/);
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", level: 1 })).toBeVisible();
    } finally {
      await CohortGroupModel.updateOne({ _id: cohortId }, { $set: { settings: original.settings } });
      await deleteMockUser(email);
      await CohortGroupModel.deleteOne({ _id: cohortId });
    }
  });

  test("system boundary exposes retry and overview navigation for a failed system page", async ({ page, context }) => {
    test.setTimeout(90_000);

    const email = `e2e-qa-system-error-${randomUUID()}@ubu.ac.th`;
    await connectE2eDb();
    const settingsCollection = mongoose.connection.db!.collection("appsettings");
    const original = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
    const hadSettings = Boolean(original);
    if (!original) await AppSettingsModel.create({ _id: APP_SETTINGS_ID });

    try {
      await loginAs(context, {
        email,
        name: "E2E System Error Boundary Admin",
        isSuperAdmin: true,
        status: "active",
      });

      // The system page renders this value as text. A raw BSON object bypasses
      // Mongoose's Number cast and causes a real server render failure inside
      // /admin/system's segment.
      await settingsCollection.updateOne({ _id: APP_SETTINGS_ID }, { $set: { currentAcademicYear: { malformed: true } } });
      await page.goto("/admin/system/settings", { waitUntil: "commit" });
      const errorTitle = page.locator('[data-slot="alert-title"]');
      await expect(errorTitle).toHaveText("โหลดหน้าระบบไม่สำเร็จ");
      await expect(page.getByRole("button", { name: "ลองอีกครั้ง", exact: true })).toBeVisible();
      await expect(page.getByRole("link", { name: "กลับภาพรวมทุกรุ่น", exact: true })).toHaveAttribute("href", "/admin");

      await page.getByRole("button", { name: "ลองอีกครั้ง", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/system\/settings\/?$/);
      await expect(errorTitle).toHaveText("โหลดหน้าระบบไม่สำเร็จ");

      await settingsCollection.updateOne({ _id: APP_SETTINGS_ID }, { $set: { currentAcademicYear: original?.currentAcademicYear } });
      await page.getByRole("link", { name: "กลับภาพรวมทุกรุ่น", exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/?$/);
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", level: 1 })).toBeVisible();
    } finally {
      if (hadSettings) {
        await settingsCollection.updateOne(
          { _id: APP_SETTINGS_ID },
          { $set: { currentAcademicYear: original?.currentAcademicYear } },
        );
      } else {
        await settingsCollection.deleteOne({ _id: APP_SETTINGS_ID });
      }
      await deleteMockUser(email);
    }
  });
});
