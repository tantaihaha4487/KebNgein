import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";

test.describe("mock auth", () => {
  test("mock admin login lands on the admin dashboard", async ({ page, context }) => {
    const email = `e2e-admin-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Admin", role: "admin", status: "active" });

    await page.goto("/");
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole("heading", { name: "แดชบอร์ดแอดมิน" })).toBeVisible();
  });

  test("mock member login lands on the member dashboard", async ({ page, context }) => {
    const email = `e2e-member-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Member", role: "member", status: "active" });

    await page.goto("/");
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { name: /สวัสดี, E2E Member/ })).toBeVisible();
  });
});
