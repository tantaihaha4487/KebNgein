import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { deleteMockUser } from "./helpers/billing";
import { createRandomTestCohort, randomTestStudentId } from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";

test.describe("QA: member session and navigation", () => {
  test("active member can sign out and no longer reopen a protected page", async ({ page, context }) => {
    const email = `e2e-qa-member-signout-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "สมาชิกทดสอบออกจากระบบ", status: "active" });

    try {
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: "รายการของฉัน" })).toBeVisible();

      const trigger = page.getByRole("button", { name: "ออกจากระบบ", exact: true });
      const dialog = page.getByRole("alertdialog", { name: "ออกจากระบบใช่ไหม?" });
      await trigger.click();
      await expect(dialog).toBeVisible();
      const cancel = dialog.getByRole("button", { name: "ยกเลิก" });
      await expect(cancel).toBeFocused();
      await cancel.click();
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      await expect(page).toHaveURL(/\/dashboard$/);
      expect((await (await context.request.get("/api/auth/session")).json())?.user).toBeTruthy();

      await trigger.click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "ออกจากระบบ", exact: true }).click();
      await expect(page).toHaveURL(/\/$/);
      await expect(page.getByRole("button", { name: "เข้าสู่ระบบด้วย Google" })).toBeVisible();

      // Keep the diagnostic output value-free: this records whether the browser
      // still has an Auth.js session cookie and whether the server still sees a
      // user, without ever printing the token itself.
      const sessionCookies = (await context.cookies())
        .filter(({ name }) => name.includes("authjs.session-token"))
        .map(({ name, expires }) => `${name}:${expires > 0 ? "present" : "expired"}`);
      console.log(`[qa-session] after sign-out cookies: ${sessionCookies.join(", ") || "none"}`);
      expect(sessionCookies.filter((cookie) => cookie.endsWith(":present"))).toHaveLength(0);

      const sessionResponse = await context.request.get("/api/auth/session");
      expect(sessionResponse.ok()).toBeTruthy();
      const sessionBody = (await sessionResponse.json()) as { user?: unknown } | null;
      console.log(`[qa-session] after sign-out server user present: ${Boolean(sessionBody?.user)}`);
      expect(sessionBody?.user).toBeFalsy();

      // A fresh protected navigation must still be treated as signed out.
      await page.goto("/dashboard");
      const loginUrl = new URL(page.url());
      expect(loginUrl.pathname).toBe("/");
      expect(loginUrl.searchParams.get("callbackUrl")).toContain("/dashboard");
      await expect(page.getByRole("button", { name: "เข้าสู่ระบบด้วย Google" })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });

  for (const role of ["group", "super"] as const) {
    test(`${role} admin can switch from both member pages to the correct admin page`, async ({ page, context }) => {
      const email = `e2e-admin-dashboard-back-${randomUUID()}@ubu.ac.th`;
      const name = "แอดมินทดสอบ";
      const cohort = await createRandomTestCohort();
      const studentId = randomTestStudentId(cohort.cohortCode);

      try {
        const studentRecordId = role === "super"
          ? await createAvailableStudentRecord({ studentId, fullName: name })
          : undefined;
        await loginAs(context, {
          email, name, status: "active",
          groupId: cohort.groupId,
          cohortCode: cohort.cohortCode,
          isGroupAdmin: role === "group",
          isSuperAdmin: role === "super",
          ...(studentRecordId ? { studentRecordId } : {}),
        });

        const adminPath = role === "group" ? `/admin/${cohort.cohortCode}` : "/admin";
        await page.goto(adminPath);
        const myItemsLink = page.getByRole("banner").getByRole("link", { name: "รายการของฉัน", exact: true });
        if (test.info().project.use.isMobile) {
          await expect(myItemsLink.getByText("ของฉัน", { exact: true })).toBeVisible();
        }
        await myItemsLink.click();
        await expect(page).toHaveURL("/dashboard");
        await page.reload();
        for (const [path, title] of [["/dashboard", "รายการของฉัน"], ["/balance", "เงินกองกลาง"]] as const) {
          await page.goto(path);
          await page.reload();
          await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
          const adminLink = page.getByRole("banner").getByRole("link", { name: "แอดมิน", exact: true });
          await expect(adminLink).toBeVisible();
          await expect(adminLink).toHaveAttribute("href", adminPath);
          const adminBox = await adminLink.boundingBox();
          const account = page.getByRole("button", { name: "เมนูบัญชี" });
          const accountBox = await account.boundingBox();
          expect(adminBox?.height).toBeGreaterThanOrEqual(44);
          expect(adminBox?.width).toBeGreaterThanOrEqual(44);
          if (!adminBox || !accountBox) throw new Error("Expected both header actions to be visible");
          expect(adminBox.x + adminBox.width).toBeLessThanOrEqual(accountBox.x);

          const menu = page.getByRole("navigation", { name: "เมนูสมาชิก" });
          const tabs = menu.getByRole("link");
          await expect(tabs).toHaveCount(2);
          expect((await tabs.nth(0).boundingBox())?.y).toEqual((await tabs.nth(1).boundingBox())?.y);
          await adminLink.click();
          await expect(page).toHaveURL(adminPath);
        }
      } finally {
        await deleteMockUser(email);
        if (role === "super") await deleteStudentRecord(studentId);
      }
    });
  }

  test("member balance page returns to the dashboard through its nav tab", async ({ page, context }) => {
    const email = `e2e-qa-member-balance-back-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "สมาชิกทดสอบย้อนกลับ", status: "active" });

    try {
      await page.goto("/balance");
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();

      await expect(page.getByRole("banner").getByRole("link", { name: "แอดมิน", exact: true })).toHaveCount(0);
      const backLink = page.getByRole("navigation", { name: "เมนูสมาชิก" }).getByRole("link", { name: "รายการของฉัน", exact: true });
      await expect(backLink).toBeVisible();
      await backLink.click();

      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("heading", { name: "รายการของฉัน" })).toBeVisible();
      await expect(page.getByRole("banner").getByRole("link", { name: "แอดมิน", exact: true })).toHaveCount(0);
    } finally {
      await deleteMockUser(email);
    }
  });
});
