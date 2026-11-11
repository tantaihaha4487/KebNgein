import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

type OverviewDestination = {
  href: string;
  label: string;
  heading: string;
  content: RegExp | string;
};

const overviewDestinations: OverviewDestination[] = [
  {
    href: "/admin/system/batches/new",
    label: "สร้างรายการข้ามรุ่น",
    heading: "สร้างรายการเก็บเงินข้ามรุ่น",
    content: "รายละเอียดรายการ",
  },
  {
    href: "/admin/system/cohorts",
    label: "จัดการรุ่น",
    heading: "จัดการรุ่น",
    content: /รุ่นที่เปิดใช้งาน/,
  },
  {
    href: "/admin/system/settings#academic-year",
    label: "เลื่อนปีการศึกษา",
    heading: "ปีการศึกษา",
    content: "ปีการศึกษาปัจจุบัน",
  },
];

test.describe("QA: Super-admin overview navigation", () => {
  test("opens every visible system destination from the overview", async ({ page, context }) => {
    test.setTimeout(120_000);
    const email = `e2e-qa-overview-navigation-${randomUUID()}@ubu.ac.th`;

    try {
      // Cohort 65 is seeded by globalSetup. Passing it keeps this navigation-only
      // test from allocating another two-digit cohort just to mint a session.
      await loginAs(context, {
        email,
        name: "E2E QA Overview Navigation",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });

      for (const destination of overviewDestinations) {
        await page.goto("/admin");
        await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", exact: true })).toBeVisible();

        const action = page.locator("main").getByRole("link", { name: destination.label, exact: true });
        await expect(action).toHaveCount(1);
        await expect(action).toBeVisible();
        await action.click();

        await expect(page).toHaveURL(new RegExp(`${destination.href.replaceAll("/", "\\/")}\\/?$`));
        await expect(page.getByRole("heading", { name: destination.heading, exact: true })).toBeVisible();
        await expect(page.getByText(destination.content, { exact: typeof destination.content === "string" })).toBeVisible();
      }

      // The student-management destination is exposed by the system navigation
      // rather than as an overview header action. Desktop renders the link;
      // mobile exposes the same link through the menu trigger.
      await page.goto("/admin");
      const systemNavigation = page.getByRole("navigation", { name: "เมนูระบบ" });
      const desktopStudentsLink = systemNavigation.getByRole("link", { name: "นักศึกษาทั้งหมด", exact: true });
      if (await desktopStudentsLink.isVisible()) {
        await desktopStudentsLink.click();
      } else {
        await systemNavigation.getByRole("button").click();
        await expect(page.getByRole("menuitem", { name: "นักศึกษาทั้งหมด", exact: true })).toBeVisible();
        await page.getByRole("menuitem", { name: "นักศึกษาทั้งหมด", exact: true }).click();
      }

      await expect(page).toHaveURL(/\/admin\/system\/students\/?$/);
      await expect(page.getByRole("heading", { name: "นักศึกษาทุกรุ่น", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: /^รายชื่อนักศึกษา(?: \(\d+\))?$/ })).toBeVisible();
      await expect(page.getByRole("search")).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });
});
