import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

test.describe("QA: member session status guards", () => {
  test("an onboarding account opening the dashboard is sent to the PDPA step", async ({ page, context }) => {
    const email = `e2e-qa-status-guard-onboarding-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "QA onboarding status guard",
        status: "onboarding",
        cohortCode: "65",
      });

      await page.goto("/dashboard", { waitUntil: "commit" });

      await expect(page).toHaveURL(/\/onboarding$/);
      await expect(page.getByRole("heading", { name: "ยินยอมนโยบายความเป็นส่วนตัว (PDPA)", level: 1 })).toBeVisible();
      await expect(page.getByRole("checkbox", { name: /ฉันรับทราบและยินยอม/ })).toBeVisible();
      await expect(page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });

  test("a pending account opening the dashboard is sent to the waiting-for-review step", async ({ page, context }) => {
    const email = `e2e-qa-status-guard-pending-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "QA pending status guard",
        status: "pending",
        cohortCode: "65",
      });

      await page.goto("/dashboard", { waitUntil: "commit" });

      await expect(page).toHaveURL(/\/onboarding\/pending$/);
      await expect(page.getByRole("heading", { name: "รอแอดมินตรวจสอบ", level: 1 })).toBeVisible();
      await expect(page.getByText("เมื่อแอดมินอนุมัติ คุณจะเข้าใช้งานได้ทันที", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "ตรวจสอบสถานะอีกครั้ง" })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });

  test("a rejected account opening the dashboard is sent to the retry step", async ({ page, context }) => {
    const email = `e2e-qa-status-guard-rejected-${randomUUID()}@ubu.ac.th`;

    try {
      await loginAs(context, {
        email,
        name: "QA rejected status guard",
        status: "rejected",
        cohortCode: "65",
      });

      await page.goto("/dashboard", { waitUntil: "commit" });

      await expect(page).toHaveURL(/\/onboarding\/rejected$/);
      await expect(page.getByRole("heading", { name: "คำขอไม่ผ่าน", level: 1 })).toBeVisible();
      await expect(page.getByLabel("รหัสนักศึกษา")).toBeVisible();
      await expect(page.getByRole("button", { name: "ส่งอีกครั้ง" })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });
});
