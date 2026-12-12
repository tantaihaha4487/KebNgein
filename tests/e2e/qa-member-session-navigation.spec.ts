import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { deleteMockUser } from "./helpers/billing";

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

  test("member balance page returns to the dashboard through its nav tab", async ({ page, context }) => {
    const email = `e2e-qa-member-balance-back-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "สมาชิกทดสอบย้อนกลับ", status: "active" });

    try {
      await page.goto("/balance");
      await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible();

      const backLink = page.getByRole("navigation", { name: "เมนูสมาชิก" }).getByRole("link", { name: "รายการของฉัน", exact: true });
      await expect(backLink).toBeVisible();
      await backLink.click();

      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("heading", { name: "รายการของฉัน" })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });
});
