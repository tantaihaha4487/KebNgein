import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AuditLogModel, UserModel } from "@/lib/db/models";
import { connectE2eDb } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

test.describe("QA: super-admin role management", () => {
  test("shows role tabs, guards unverified users, and appoints a Super admin", async ({ page, context }) => {
    test.setTimeout(90_000);
    const id = randomUUID();
    const actorEmail = `e2e-qa-system-role-actor-${id}@ubu.ac.th`;
    const targetEmail = `e2e-qa-system-role-target-${id}@ubu.ac.th`;
    const unverifiedEmail = `e2e-qa-system-role-unverified-${id}@ubu.ac.th`;

    try {
      await connectE2eDb();
      const target = await UserModel.create({
        googleId: `mock-${targetEmail}`,
        email: targetEmail,
        name: "E2E QA Role Target",
        emailVerified: true,
        status: "active",
        isSuperAdmin: false,
        superAdminSource: null,
        isGroupAdmin: false,
        isMockUser: true,
      });
      await UserModel.create({
        googleId: `mock-${unverifiedEmail}`,
        email: unverifiedEmail,
        name: "E2E QA Unverified Target",
        emailVerified: false,
        status: "active",
        isSuperAdmin: false,
        superAdminSource: null,
        isGroupAdmin: false,
        isMockUser: true,
      });

      const actorId = await loginAs(context, {
        email: actorEmail,
        name: "E2E QA Role Actor",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });

      await page.goto("/admin/system/admins", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "จัดการผู้ดูแล", exact: true })).toBeVisible();

      const superTab = page.getByRole("tab", { name: /ซูเปอร์แอดมิน/ });
      const groupTab = page.getByRole("tab", { name: /แอดมินรุ่น/ });
      await expect(superTab).toBeVisible();
      await expect(groupTab).toBeVisible();
      await groupTab.click();
      await expect(page.getByLabel("เลือกรุ่น")).toBeVisible();
      await superTab.click();

      const search = page.getByLabel("ค้นหาด้วยชื่อหรืออีเมล");
      await search.fill(unverifiedEmail);
      const unverifiedResult = page.getByText(unverifiedEmail, { exact: true }).locator("..").locator("..");
      await expect(unverifiedResult).toBeVisible();
      await expect(unverifiedResult).toContainText("ยังไม่ยืนยันอีเมล");
      await expect(unverifiedResult.getByRole("button", { name: "แต่งตั้ง", exact: true })).toBeDisabled();

      await search.fill(targetEmail);
      const targetResult = page.getByText(targetEmail, { exact: true }).locator("..").locator("..");
      await expect(targetResult).toBeVisible();
      await expect(targetResult).toContainText("ยืนยันอีเมลแล้ว");
      const appointButton = targetResult.getByRole("button", { name: "แต่งตั้ง", exact: true });
      await expect(appointButton).toBeEnabled();
      await appointButton.click();

      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "แต่งตั้งซูเปอร์แอดมินแล้ว" }).last()).toBeVisible();
      const appointedTargetRow = page.locator('tr:visible, article[data-slot="row-card"]:visible').filter({ hasText: targetEmail });
      await expect(appointedTargetRow.getByText("แต่งตั้งโดยซูเปอร์แอดมิน", { exact: true })).toBeVisible();
      if (test.info().project.name === "mobile-chromium") {
        const source = appointedTargetRow.getByText("แต่งตั้งโดยซูเปอร์แอดมิน", { exact: true });
        const demote = appointedTargetRow.getByRole("button", { name: "ลดสิทธิ์", exact: true });
        const [statusBox, actionBox] = await Promise.all([source.boundingBox(), demote.boundingBox()]);
        expect(statusBox).not.toBeNull();
        expect(actionBox).not.toBeNull();
        expect(Math.abs(statusBox!.height - actionBox!.height)).toBeLessThanOrEqual(1);
        expect(actionBox!.height).toBeGreaterThanOrEqual(44);
      }


      const persisted = await UserModel.findById(target._id, {
        isSuperAdmin: 1,
        superAdminSource: 1,
        status: 1,
      }).lean();
      expect(persisted?.isSuperAdmin).toBe(true);
      expect(persisted?.superAdminSource).toBe("ui");
      expect(persisted?.status).toBe("active");

      const audit = await AuditLogModel.findOne({
        actorUserId: actorId,
        actorEmail: actorEmail.toLowerCase(),
        category: "cohort",
        action: "super_admin_appointed",
        entityType: "user",
        entityId: target._id,
      }).lean();
      expect(audit).toBeTruthy();
      expect(audit?.groupId).toBeNull();
      expect(audit?.metadata).toMatchObject({ email: targetEmail, source: "ui" });
    } finally {
      await connectE2eDb();
      const createdTarget = await UserModel.findOne({ email: targetEmail }).select("_id").lean();
      if (createdTarget) {
        await AuditLogModel.deleteMany({ entityType: "user", entityId: createdTarget._id });
      }
      await deleteMockUser(targetEmail);
      await deleteMockUser(unverifiedEmail);
      await deleteMockUser(actorEmail);
    }
  });
});
