import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";

test.describe("mock auth", () => {
  test("mock admin login lands on the admin dashboard", async ({ page, context }) => {
    const email = `e2e-admin-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Admin", isSuperAdmin: true, status: "active" });

    await page.goto("/");
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น" })).toBeVisible();
  });

  test("mock member login lands on the member dashboard", async ({ page, context }) => {
    const email = `e2e-member-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Member", status: "active" });

    await page.goto("/");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: "รายการของฉัน" })).toBeVisible();
  });

  test("admin can dismiss the logout confirmation with Escape or confirm sign-out", async ({ page, context }) => {
    const email = `e2e-admin-logout-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Admin", isSuperAdmin: true, status: "active" });

    await page.goto("/admin");
    const trigger = page.getByRole("button", { name: "ออกจากระบบ", exact: true });
    const dialog = page.getByRole("alertdialog", { name: "ออกจากระบบใช่ไหม?" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "ยกเลิก" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page).toHaveURL(/\/admin$/);
    expect((await (await context.request.get("/api/auth/session")).json())?.user).toBeTruthy();

    await trigger.click();
    await dialog.getByRole("button", { name: "ออกจากระบบ", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("button", { name: "เข้าสู่ระบบด้วย Google" })).toBeVisible();
    expect((await (await context.request.get("/api/auth/session")).json())?.user).toBeFalsy();
  });
});
