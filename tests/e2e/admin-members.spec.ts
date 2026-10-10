import { randomUUID } from "node:crypto";
import { test, expect, type Locator } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { deleteMockUser } from "./helpers/billing";

/** Same hydration-race guard the collections spec uses. */
async function clickUntilVisible(trigger: Locator, target: Locator): Promise<void> {
  await expect(async () => {
    await trigger.click();
    await expect(target).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

function randomStudentId(): string {
  return Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("");
}

/**
 * Requirement §8.1: an active user with no Student Record is silently skipped by every
 * collection, whatever "รวมแอดมินในรายการเก็บเงิน" is set to — which is exactly how a
 * bootstrap admin ends up wondering why they were never billed. These cover the surface
 * that makes that state visible and the action that resolves it.
 */
test.describe("admin members — unlinked users", () => {
  test("an unlinked admin is flagged as not billable and can be linked to a Student Record", async ({
    page,
    context,
  }) => {
    const email = `e2e-unlinked-admin-${randomUUID()}@ubu.ac.th`;
    const studentId = randomStudentId();

    await loginAs(context, {
      email,
      name: "E2E Unlinked Admin",
      role: "admin",
      status: "active",
      studentRecordId: null,
    });
    const recordId = await createAvailableStudentRecord({
      studentId,
      fullName: "E2E Unlinked Admin Roster",
      rosterEmail: email,
    });

    try {
      await page.goto("/admin/members?tab=members");

      const row = page.locator("tbody tr").filter({ hasText: email });
      await expect(row).toContainText("ยังไม่เชื่อม — ไม่ถูกเรียกเก็บเงิน");

      const dialog = page.getByRole("dialog");
      await clickUntilVisible(row.getByRole("button", { name: "เชื่อมรหัสนักศึกษา" }), dialog);

      // The roster email matches this admin, so their own record is preselected.
      const select = dialog.getByLabel("เลือกรหัสนักศึกษาที่ยังว่าง");
      await expect(select).toHaveValue(recordId);
      await expect(select.locator("option", { hasText: studentId })).toContainText("ตรงกับอีเมลในรายชื่อ");

      await dialog.getByRole("button", { name: "ยืนยันการเชื่อม" }).click();

      await expect(page).toHaveURL(/\/admin\/members\?tab=members$/);
      const linkedRow = page.locator("tbody tr").filter({ hasText: email });
      await expect(linkedRow).toContainText(studentId);
      await expect(linkedRow).not.toContainText("ยังไม่เชื่อม");
      await expect(linkedRow.getByRole("button", { name: "เชื่อมรหัสนักศึกษา" })).toHaveCount(0);
    } finally {
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });

  test("re-linking a user who already has a Student Record is rejected", async ({ page, context }) => {
    const email = `e2e-relink-admin-${randomUUID()}@ubu.ac.th`;
    const firstStudentId = randomStudentId();
    const secondStudentId = randomStudentId();

    const userId = await loginAs(context, {
      email,
      name: "E2E Relink Admin",
      role: "admin",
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
      const first = await page.request.post(`/api/admin/members/${userId}/link-student-record`, {
        form: { studentRecordId: firstRecordId },
        maxRedirects: 0,
      });
      expect(first.status()).toBe(303);
      expect(first.headers()["location"]).not.toContain("error=");

      // A second link attempt must not silently move the user to a different record.
      const second = await page.request.post(`/api/admin/members/${userId}/link-student-record`, {
        form: { studentRecordId: secondRecordId },
        maxRedirects: 0,
      });
      expect(second.status()).toBe(303);
      expect(second.headers()["location"]).toContain("error=already-has-student-record");

      await page.goto("/admin/members?tab=members");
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
      const response = await page.request.post(`/api/admin/members/${userId}/link-student-record`, {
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

/**
 * The approval queue used to be its own route. It is now a tab of this page, which only
 * works if an admin can still tell a request is waiting — hence the nav count and the
 * queue-first default tab.
 *
 * Counts are asserted as "at least one", never as an exact number: the desktop and mobile
 * projects run concurrently against one test DB, so another spec's pending user can be in
 * flight at any moment.
 */
test.describe("admin members — approval queue tab", () => {
test("a waiting request shows a count on the สมาชิก nav item", async ({ page, context, browser, isMobile }) => {
    const pendingEmail = `e2e-navbadge-pending-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-navbadge-admin-${randomUUID()}@ubu.ac.th`;

    const pendingContext = await browser.newContext();
    try {
      await loginAs(pendingContext, { email: pendingEmail, name: "E2E Nav Badge", status: "pending" });
      await loginAs(context, { email: adminEmail, name: "E2E Nav Badge Admin", role: "admin", status: "active" });

      await page.goto("/admin");

      const nav = page.getByRole("navigation", { name: "เมนูแอดมิน" });
      let navLink: Locator;
      if (isMobile) {
        await clickUntilVisible(
          nav.getByRole("button", { name: /^เมนูแอดมิน:/ }),
          page.getByRole("menu"),
        );
        navLink = page.getByRole("menuitem", { name: /^สมาชิก \(\d+ คำขอรอตรวจสอบ\)$/ });
      } else {
        navLink = nav.getByRole("link", { name: /^สมาชิก \(\d+ คำขอรอตรวจสอบ\)$/ });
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

  test("with a request waiting, /admin/members opens on the queue tab", async ({
    page,
    context,
    browser,
  }) => {
    const pendingEmail = `e2e-defaulttab-pending-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-defaulttab-admin-${randomUUID()}@ubu.ac.th`;

    const pendingContext = await browser.newContext();
    try {
      await loginAs(pendingContext, { email: pendingEmail, name: "E2E Default Tab", status: "pending" });
      await loginAs(context, { email: adminEmail, name: "E2E Default Tab Admin", role: "admin", status: "active" });

      // No ?tab= — the queue is non-empty, so it should surface itself.
      await page.goto("/admin/members");

      const tabs = page.getByRole("navigation", { name: "มุมมองสมาชิก" });
      await expect(tabs.getByRole("link", { name: /^รอตรวจสอบ/ })).toHaveAttribute("aria-current", "page");
      await expect(tabs.getByRole("link", { name: /^สมาชิก/ })).not.toHaveAttribute("aria-current", "page");
      await expect(page.locator("tbody tr").filter({ hasText: pendingEmail })).toBeVisible();

      // And the members tab is still one click away, with the admin in it.
      await tabs.getByRole("link", { name: /^สมาชิก/ }).click();
      await expect(page).toHaveURL(/\/admin\/members\?tab=members$/);
      await expect(page.locator("tbody tr").filter({ hasText: adminEmail })).toBeVisible();
    } finally {
      await pendingContext.close();
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });
});
