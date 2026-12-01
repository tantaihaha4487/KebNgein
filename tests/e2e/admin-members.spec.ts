import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { expectDialogFocusContained } from "./helpers/dialog-focus";
import { visibleRecord } from "./helpers/ui";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";

registerTestCohortReservationCleanup();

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
      const linkedRow = visibleRecord(page, email);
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
      const row = visibleRecord(page, email);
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

test.describe("admin members — phone roster", () => {
  test("keeps search reachable and prioritizes member name, student ID, and role", async ({ page, context }) => {
    test.setTimeout(90_000);
    const adminEmail = `e2e-members-roster-admin-${randomUUID()}@ubu.ac.th`;
    const cohortCode = (await createRandomTestCohort()).cohortCode;
    const members = Array.from({ length: 8 }, (_, index) => ({
      email: `e2e-members-roster-${index}-${randomUUID()}@ubu.ac.th`,
      name: `E2E Member Roster ${index + 1}`,
      studentId: randomTestStudentId(cohortCode),
    }));
    const studentIds = members.map((member) => member.studentId);
    const target = members[3];

    try {
      for (const member of members) {
        const studentRecordId = await createAvailableStudentRecord({ studentId: member.studentId, fullName: member.name });
        await createActiveLinkedMember({ email: member.email, name: member.name, studentRecordId });
      }
      await loginAs(context, { email: adminEmail, name: "E2E Members Roster Admin", isGroupAdmin: true, cohortCode, status: "active" });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/${cohortCode}/members`);

      const search = page.getByRole("search");
      await expect(search).toHaveCSS("position", "sticky");
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const searchBox = await search.boundingBox();
      expect(searchBox?.y).toBeGreaterThan(0);
      expect(searchBox?.y).toBeLessThan(180);

      await search.getByRole("searchbox").fill(target.studentId);
      await search.getByRole("button", { name: "ค้นหา" }).click();
      const row = page.locator('[data-slot="row-card"]').filter({ hasText: target.studentId });
      await expect(row).toContainText(target.name);
      const rowText = await row.innerText();
      expect(rowText.indexOf(target.name)).toBeLessThan(rowText.indexOf(target.studentId));
      expect(rowText).toContain("สมาชิก");
      await expect(row).toContainText(target.email);
    } finally {
      for (const member of members) await deleteMockUser(member.email);
      for (const studentId of studentIds) await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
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

      if (isMobile) await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/admin/system/cohorts");

      const nav = page.getByRole("navigation", { name: "เมนูระบบ" });
      if (isMobile) {
        const trigger = nav.getByRole("button");
        await expect(trigger).toBeVisible();
        const currentLabel = nav.locator("[data-mobile-nav-label]");
        await expect(currentLabel).toHaveCount(1);
        expect(await currentLabel.evaluate((element) => {
          const style = getComputedStyle(element);
          return element.scrollWidth <= element.clientWidth + 1 && style.whiteSpace === "nowrap";
        })).toBe(true);

        await trigger.click();
        const pendingItem = page.getByRole("menuitem").filter({ hasText: "คำขอรอตรวจสอบ" });
        await expect(pendingItem).toHaveCount(1);
        await expect(pendingItem).toHaveAttribute("href", "/admin/system/pending");
        await expect(pendingItem).toContainText("คำขอรอตรวจสอบ");
        const badge = pendingItem.locator('[data-slot="badge"]');
        await expect(badge).toHaveCount(1);
        expect(Number(await badge.innerText())).toBeGreaterThanOrEqual(1);

        for (const item of await page.getByRole("menuitem").all()) {
          expect(await item.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        }
        await page.keyboard.press("Escape");
      } else {
        const navLink = nav.getByRole("link", { name: /^คำขอรอตรวจสอบ \d+ คำขอรอตรวจสอบ$/ });
        await expect(navLink).toBeVisible();

        // Visible link text leads the accessible name, followed by the count and what it counts.
        await expect(navLink).toHaveAccessibleName(/^คำขอรอตรวจสอบ \d+ คำขอรอตรวจสอบ$/);
        await expect(navLink).toContainText("คำขอรอตรวจสอบ");
        const badgeText = await navLink.locator('[data-slot="badge"]').innerText();
        expect(Number(badgeText)).toBeGreaterThanOrEqual(1);
      }

      await page.setViewportSize({ width: 820, height: 1180 });
      await page.goto("/admin/system/pending");
      await expect(page.getByRole("heading", { name: "คิวผู้ใช้รอตรวจสอบ" })).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
      await expect(visibleRecord(page, pendingEmail)).toBeVisible();

      await page.setViewportSize({ width: 1440, height: 1000 });
      await expect(page.getByRole("table")).toBeVisible();
      await expect(visibleRecord(page, pendingEmail)).toBeVisible();

      await page.goto("/admin");
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น" })).toBeVisible();
      await page.setViewportSize({ width: 820, height: 1180 });
      await expect(page.getByRole("table")).toHaveCount(0);
      await page.setViewportSize({ width: 1440, height: 1000 });
      await expect(page.getByRole("table")).toBeVisible();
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

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/admin/65/members");

      await expect(page.getByRole("navigation", { name: "มุมมองสมาชิก" })).toHaveCount(0);
      await expect(visibleRecord(page, pendingEmail)).toHaveCount(0);
      await expect(visibleRecord(page, adminEmail)).toBeVisible();
      await expect(page.getByRole("navigation", { name: "เมนูระบบ" })).toHaveCount(0);
      await expect(page.getByRole("search")).toHaveCSS("position", "sticky");
    } finally {
      await pendingContext.close();
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });
});

test.describe("admin members — onboarding rejection confirmation", () => {
  test("reject opens a reason dialog and does not change the request until confirmed", async ({ page, context, browser }) => {
    const pendingEmail = `e2e-reject-confirm-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-reject-confirm-admin-${randomUUID()}@ubu.ac.th`;
    const pendingContext = await browser.newContext();
    try {
      const pendingUserId = await loginAs(pendingContext, { email: pendingEmail, name: "E2E Reject Confirm", status: "pending" });
      await loginAs(context, { email: adminEmail, name: "E2E Reject Admin", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/pending");

      const request = visibleRecord(page, pendingEmail);
      await expect(request.getByRole("button", { name: "ปฏิเสธคำขอ…" })).toBeVisible();
      await request.getByRole("button", { name: "ปฏิเสธคำขอ…" }).click();

      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "ปฏิเสธ E2E Reject Confirm" })).toBeVisible();
      const reason = dialog.getByLabel("เหตุผล");
      await expect(reason).toHaveAttribute("required", "");
      await expect(reason).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("button", { name: "ยกเลิก" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("button", { name: "ยืนยันปฏิเสธ" })).toBeFocused();
      await expect(request).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(request).toBeVisible();

      await request.getByRole("button", { name: "ปฏิเสธคำขอ…" }).click();
      await dialog.getByLabel("เหตุผล").fill("ตรวจสอบแล้ว รหัสนักศึกษาไม่ตรงกับข้อมูล");
      let releaseRequest!: () => void;
      const requestGate = new Promise<void>((resolve) => { releaseRequest = resolve; });
      let submissionCount = 0;
      const rejectRoute = `**/api/admin/system/users/${pendingUserId}/reject`;
      await page.route(rejectRoute, async (route) => {
        submissionCount += 1;
        await requestGate;
        await route.continue();
      });
      try {
        const submitButton = dialog.locator('form button[type="submit"]');
        await submitButton.click();
        await expect(submitButton).toBeDisabled();
        await expect.poll(() => submissionCount).toBe(1);
        await dialog.locator("form").evaluate((form) => (form as HTMLFormElement).requestSubmit());
        await expect.poll(() => submissionCount).toBe(1);
        releaseRequest();
        await expect(request).toHaveCount(0);
      } finally {
        releaseRequest();
        await page.unroute(rejectRoute);
      }
    } finally {
      await pendingContext.close();
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });

  test("approve disables and ignores repeated form submissions while the request is in flight", async ({ page, context, browser }) => {
    const pendingEmail = `e2e-approve-submit-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-approve-submit-admin-${randomUUID()}@ubu.ac.th`;
    const pendingContext = await browser.newContext();
    try {
      const pendingUserId = await loginAs(pendingContext, { email: pendingEmail, name: "E2E Approve Submit", status: "pending" });
      await loginAs(context, { email: adminEmail, name: "E2E Approve Admin", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/pending");

      const request = visibleRecord(page, pendingEmail);
      await request.getByRole("button", { name: "อนุมัติ" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("รหัสนักศึกษา").fill(randomTestStudentId());

      let releaseRequest!: () => void;
      const requestGate = new Promise<void>((resolve) => { releaseRequest = resolve; });
      let submissionCount = 0;
      const approveRoute = `**/api/admin/system/users/${pendingUserId}/approve`;
      await page.route(approveRoute, async (route) => {
        submissionCount += 1;
        await requestGate;
        await route.fulfill({ status: 303, headers: { location: "/admin/system/pending" } });
      });
      try {
        const submitButton = dialog.locator('form button[type="submit"]');
        await submitButton.click();
        await expect(submitButton).toBeDisabled();
        await expect.poll(() => submissionCount).toBe(1);
        await dialog.locator("form").evaluate((form) => (form as HTMLFormElement).requestSubmit());
        await expect.poll(() => submissionCount).toBe(1);
        const navigation = page.waitForNavigation({ waitUntil: "domcontentloaded" });
        releaseRequest();
        await navigation;
        await expect(page).toHaveURL(/\/admin\/system\/pending$/);
      } finally {
        releaseRequest();
        await page.unroute(approveRoute);
      }
    } finally {
      await pendingContext.close();
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });
});

test.describe("admin members — role confirmation focus", () => {
  test("Group admin role confirmation keeps keyboard focus within the dialog", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const memberEmail = `e2e-role-focus-member-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-role-focus-admin-${randomUUID()}@ubu.ac.th`;
    const memberName = `E2E Role Focus ${randomUUID().slice(0, 8)}`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName, rosterEmail: memberEmail });
    await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
    await loginAs(context, { email: adminEmail, name: "E2E Role Focus Admin", isSuperAdmin: true, status: "active" });

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/${cohort.cohortCode}/members`);
      const memberRow = visibleRecord(page, memberEmail);
      await expect(memberRow).toBeVisible();
      await memberRow.getByRole("button", { name: "ตั้งเป็นแอดมินรุ่น" }).click();

      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation.getByRole("heading", { name: `ตั้ง ${memberName} เป็นแอดมินรุ่น?` })).toBeVisible();
      await expectDialogFocusContained(page, confirmation);
      await page.keyboard.press("Escape");
      await expect(confirmation).toBeHidden();
    } finally {
      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
    }
  });
});

test.describe("admin members search", () => {
  test("searches by name, student ID, and email within the server-resolved cohort", async ({ page, context, browser }) => {
    test.setTimeout(90_000);
    const studentId = randomStudentId();
    const cohortCode = studentId.slice(0, 2);
    const otherCohortCode = String(Number(cohortCode) + 1).padStart(2, "0");
    const otherStudentId = randomTestStudentId(otherCohortCode);
    const memberEmail = `e2e-search-member-${randomUUID()}@ubu.ac.th`;
    const outsideEmail = `e2e-search-outside-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-search-admin-${randomUUID()}@ubu.ac.th`;
    const name = "E2E Searchable Member";
    const memberRecordId = await createAvailableStudentRecord({ studentId, fullName: name });
    const outsideRecordId = await createAvailableStudentRecord({ studentId: otherStudentId, fullName: name });
    const memberContext = await browser.newContext();

    try {
      await loginAs(memberContext, { email: memberEmail, name, status: "active", studentRecordId: memberRecordId, cohortCode });
      await loginAs(memberContext, { email: outsideEmail, name, status: "active", studentRecordId: outsideRecordId, cohortCode: otherCohortCode });
      await loginAs(context, { email: adminEmail, name: "E2E Search Admin", isSuperAdmin: true, status: "active", cohortCode });
      await page.goto(`/admin/${cohortCode}/members`);

      async function searchFor(value: string) {
        const form = page.getByRole("search");
        await form.getByRole("searchbox").fill(value);
        await form.getByRole("button", { name: "ค้นหา" }).click();
        await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(value);
      }

      await searchFor(name);
      await expect(visibleRecord(page, memberEmail)).toBeVisible();
      await expect(visibleRecord(page, outsideEmail)).toHaveCount(0);
      await expect(page.getByRole("status").last()).toContainText("1 จาก");

      await searchFor(studentId);
      await expect(visibleRecord(page, memberEmail)).toBeVisible();
      await searchFor(memberEmail);
      await expect(visibleRecord(page, memberEmail)).toBeVisible();

      await searchFor(`no-member-${randomUUID()}`);
      await expect(page.getByText("ไม่พบสมาชิกที่ตรงกับคำค้น", { exact: true }).filter({ visible: true })).toBeVisible();
      await page.getByRole("search").getByRole("link", { name: "ล้างคำค้น" }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBeNull();
      await expect(visibleRecord(page, memberEmail)).toBeVisible();

      await page.setViewportSize({ width: 820, height: 1180 });
      await expect(page.getByRole("table")).toHaveCount(0);
      await expect(visibleRecord(page, memberEmail)).toBeVisible();

      await page.setViewportSize({ width: 1440, height: 1000 });
      await expect(page.getByRole("table")).toBeVisible();
      await expect(visibleRecord(page, memberEmail)).toBeVisible();
    } finally {
      await memberContext.close();
      await deleteMockUser(memberEmail);
      await deleteMockUser(outsideEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(studentId);
      await deleteStudentRecord(otherStudentId);
    }
  });
});
