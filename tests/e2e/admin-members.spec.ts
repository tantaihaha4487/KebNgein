import { randomUUID } from "node:crypto";
import { test, expect, type Locator } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { deleteMockUser } from "./helpers/billing";
import { randomTestStudentId } from "./helpers/db";

function randomStudentId(): string {
  return randomTestStudentId();
}

/**
 * Cohort member pages only show users attached to that cohort. Linking a system-level
 * account to a roster record assigns it to the record's cohort and makes it visible here.
 */
test.describe("admin members — unlinked users", () => {
  test("linking a system-level admin assigns the roster cohort and makes the account visible", async ({
    page,
    context,
  }) => {
    const email = `e2e-unlinked-admin-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId();

    const userId = await loginAs(context, {
      email,
      name: "E2E Unlinked Admin",
      isSuperAdmin: true,
      status: "active",
      studentRecordId: null,
    });
    const recordId = await createAvailableStudentRecord({
      studentId,
      fullName: "E2E Unlinked Admin Roster",
      rosterEmail: email,
    });

    try {
      const response = await page.request.post(`/api/admin/system/members/${userId}/link-student-record`, {
        form: { studentRecordId: recordId },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(303);
      expect(response.headers().location).toMatch(new RegExp(`/admin/${studentId.slice(0, 2)}/members$`));

      await page.goto(`/admin/${studentId.slice(0, 2)}/members`);
      const linkedRow = page.locator("tbody tr").filter({ hasText: email });
      await expect(linkedRow).toContainText(studentId);
    } finally {
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });

  test("re-linking a user who already has a Student Record is rejected", async ({ page, context }) => {
    const email = `e2e-relink-admin-${randomUUID()}@ubu.ac.th`;
    const firstStudentId = randomStudentId();
    const secondStudentId = randomTestStudentId(firstStudentId.slice(0, 2));

    const userId = await loginAs(context, {
      email,
      name: "E2E Relink Admin",
      isSuperAdmin: true,
      status: "active",
      studentRecordId: null,
    });
    const firstRecordId = await createAvailableStudentRecord({
      studentId: firstStudentId,
      fullName: "E2E Relink Roster One",
    });
    const secondRecordId = await createAvailableStudentRecord({
      studentId: secondStudentId,
      fullName: "E2E Relink Roster Two",
    });

    try {
      const first = await page.request.post(`/api/admin/system/members/${userId}/link-student-record`, {
        form: { studentRecordId: firstRecordId },
        maxRedirects: 0,
      });
      expect(first.status()).toBe(303);
      expect(first.headers()["location"]).not.toContain("error=");

      // A second link attempt must not silently move the user to a different record.
      const second = await page.request.post(`/api/admin/system/members/${userId}/link-student-record`, {
        form: { studentRecordId: secondRecordId },
        maxRedirects: 0,
      });
      expect(second.status()).toBe(303);
      expect(second.headers()["location"]).toContain("error=already-has-student-record");

      await page.goto(`/admin/${firstStudentId.slice(0, 2)}/members`);
      const row = page.locator("tbody tr").filter({ hasText: email });
      await expect(row).toContainText(firstStudentId);
      await expect(row).not.toContainText(secondStudentId);
    } finally {
      await deleteMockUser(email);
      await deleteStudentRecord(firstStudentId);
      await deleteStudentRecord(secondStudentId);
    }
  });

  test("a non-admin cannot link Student Records", async ({ page, context }) => {
    const email = `e2e-member-link-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId();

    const userId = await loginAs(context, { email, name: "E2E Plain Member", status: "active" });
    const recordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Member Roster" });

    try {
      const response = await page.request.post(`/api/admin/system/members/${userId}/link-student-record`, {
        form: { studentRecordId: recordId },
        maxRedirects: 0,
      });
      expect(response.status()).toBe(403);
    } finally {
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });
});

/** Pending onboarding review is surfaced in the super-admin system navigation. */
test.describe("admin members — system approval queue link", () => {
  test("a waiting request shows a count on the system pending nav item", async ({ page, context, browser, isMobile }) => {
    const pendingEmail = `e2e-navbadge-pending-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-navbadge-admin-${randomUUID()}@ubu.ac.th`;

    const pendingContext = await browser.newContext();
    try {
      await loginAs(pendingContext, { email: pendingEmail, name: "E2E Nav Badge", status: "pending" });
      await loginAs(context, { email: adminEmail, name: "E2E Nav Badge Admin", isSuperAdmin: true, cohortCode: "65", status: "active" });

      await page.goto("/admin/65/members");

      const nav = page.getByRole("navigation", { name: "เมนูระบบ" });
      let navLink: Locator;
      if (isMobile) {
        navLink = nav.getByRole("link", { name: /^คำขอรอตรวจสอบ \(\d+ คำขอรอตรวจสอบ\)$/ });
      } else {
        navLink = nav.getByRole("link", { name: /^คำขอรอตรวจสอบ \(\d+ คำขอรอตรวจสอบ\)$/ });
      }
      await expect(navLink).toBeVisible();

      // The accessible name carries the number *and* what it counts — a bare digit next to
      // a nav label is meaningless to a screen reader.
      const label = await navLink.getAttribute("aria-label");
      expect(Number(label?.match(/\((\d+)/)?.[1])).toBeGreaterThanOrEqual(1);
    } finally {
      await pendingContext.close();
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });

  test("cohort members page excludes pending users and the review tab", async ({
    page,
    context,
    browser,
  }) => {
    const pendingEmail = `e2e-defaulttab-pending-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-defaulttab-admin-${randomUUID()}@ubu.ac.th`;

    const pendingContext = await browser.newContext();
    try {
      await loginAs(pendingContext, { email: pendingEmail, name: "E2E Default Tab", status: "pending" });
      await loginAs(context, { email: adminEmail, name: "E2E Default Tab Admin", isSuperAdmin: true, cohortCode: "65", status: "active" });

      await page.goto("/admin/65/members");

      await expect(page.getByRole("navigation", { name: "มุมมองสมาชิก" })).toHaveCount(0);
      await expect(page.locator("tbody tr").filter({ hasText: pendingEmail })).toHaveCount(0);
      await expect(page.locator("tbody tr").filter({ hasText: adminEmail })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "เมนูระบบ" }).getByRole("link", { name: /คำขอรอตรวจสอบ/ })).toBeVisible();
    } finally {
      await pendingContext.close();
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });
});
