import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { Types } from "mongoose";
import { problemReportFilterMessages as filterMessages } from "@/i18n/messages/th/common/problem-report-filters";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { UserModel } from "@/lib/db/models";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { adminReportsPath, REPORTS_PER_PAGE, reportReference } from "@/lib/problem-reports/contract";
import { createRandomTestCohort, registerTestCohortReservationCleanup, setTestCohortStatus } from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

test("Super Admin combines cohort and reference filters across pages, then clears them", async ({ page, context }) => {
  const selectedCohort = await createRandomTestCohort();
  const otherCohort = await createRandomTestCohort();
  const reporterId = new Types.ObjectId();
  const targetId = new Types.ObjectId();
  const otherId = new Types.ObjectId();
  const adminId = await loginAs(context, {
    email: `e2e-support-filter-${randomUUID()}@ubu.ac.th`,
    ...otherCohort,
    isSuperAdmin: true,
  });
  const targetReference = reportReference(String(targetId));
  const linkFor = (id: Types.ObjectId) => page.getByRole("link", { name: new RegExp(reportReference(String(id))) });
  const cohort = page.getByLabel(filterMessages.cohort);
  const reference = page.getByLabel(filterMessages.reference);
  const search = page.getByRole("button", { name: filterMessages.apply, exact: true });
  const previousPage = page.getByRole("link", { name: messages.pageBack });
  const nextPage = page.getByRole("link", { name: messages.pageNext });
  const noResults = page.locator("#main-content").getByText(filterMessages.noResults, { exact: true });

  try {
    await setTestCohortStatus(selectedCohort.cohortCode, "archived");
    await ProblemReportModel.insertMany([
      {
        _id: targetId,
        userId: reporterId,
        groupId: selectedCohort.groupId,
        category: "other",
        details: "Old matching report",
        status: "new",
        createdAt: new Date("2025-01-01T00:00:00Z"),
      },
      ...Array.from({ length: REPORTS_PER_PAGE }, () => ({
        userId: reporterId,
        groupId: selectedCohort.groupId,
        category: "other",
        details: "Newer report",
        createdAt: new Date("2025-01-02T00:00:00Z"),
      })),
      {
        _id: otherId,
        userId: reporterId,
        groupId: otherCohort.groupId,
        category: "other",
        details: "Report in another cohort",
        createdAt: new Date("2025-01-02T00:00:00Z"),
      },
    ]);

    await page.goto(adminReportsPath);
    const statusNav = page.getByRole("navigation", { name: messages.filter });
    await expect(statusNav.getByRole("link")).toHaveCount(6);
    const allStatuses = statusNav.getByRole("link", { name: messages.all, exact: true });
    await expect(allStatuses).toHaveAttribute("aria-current", "page");
    const originalViewport = page.viewportSize();
    const assertFiltersFit = async () => {
      const navBox = (await statusNav.boundingBox())!;
      expect(await statusNav.evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      for (const link of await statusNav.getByRole("link").all()) {
        const box = (await link.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(navBox.x);
        expect(box.x + box.width).toBeLessThanOrEqual(navBox.x + navBox.width + 1);
        expect(await link.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        await expect(link.locator('[data-slot="badge"]')).toHaveCount(0);
      }
    };
    await assertFiltersFit();
    if (originalViewport && originalViewport.width < 640) {
      await page.setViewportSize({ ...originalViewport, width: 320 });
      await assertFiltersFit();
      await page.setViewportSize(originalViewport);
    }
    await cohort.selectOption(selectedCohort.cohortCode);
    await search.click();
    await expect(page).toHaveURL((url) => url.searchParams.get("cohort") === selectedCohort.cohortCode);
    await expect(linkFor(targetId)).toHaveCount(0);
    await expect(linkFor(otherId)).toHaveCount(0);
    await nextPage.click();
    await expect(page).toHaveURL((url) => url.searchParams.get("cohort") === selectedCohort.cohortCode && url.searchParams.get("page") === "2");
    await expect(linkFor(targetId)).toBeVisible();

    await previousPage.click();
    await expect(page).toHaveURL((url) => !url.searchParams.has("page"));
    await expect(cohort).toHaveValue(selectedCohort.cohortCode);
    await expect(linkFor(targetId)).toHaveCount(0);
    await reference.fill(targetReference.toLowerCase());
    await search.click();
    await expect(page).toHaveURL((url) => url.searchParams.get("reference") === targetReference.toLowerCase());
    await expect(linkFor(targetId)).toBeVisible();
    await expect(linkFor(otherId)).toHaveCount(0);
    await expect(nextPage).toHaveCount(0);

    const resolved = statusNav.getByRole("link", { name: messages.statuses.resolved, exact: true });
    await resolved.focus();
    await expect(resolved).toBeFocused();
    await expect(resolved).toHaveCSS("outline-style", "solid");
    await expect(resolved).toHaveCSS("outline-width", "2px");
    await expect(resolved).toHaveCSS("outline-offset", "-4px");
    await resolved.press("Enter");
    await expect(page).toHaveURL((url) =>
      url.searchParams.get("status") === "resolved" &&
      url.searchParams.get("cohort") === selectedCohort.cohortCode &&
      url.searchParams.get("reference") === targetReference.toLowerCase() &&
      !url.searchParams.has("page"));
    await expect(resolved).toHaveAttribute("aria-current", "page");
    await expect(noResults).toBeVisible();
    await statusNav.getByRole("link", { name: messages.all, exact: true }).click();
    await expect(linkFor(targetId)).toBeVisible();

    await cohort.selectOption(otherCohort.cohortCode);
    await search.click();
    await expect(noResults).toBeVisible();
    await expect(linkFor(targetId)).toHaveCount(0);
    await expect(linkFor(otherId)).toHaveCount(0);

    await reference.fill(String(otherId));
    await search.click();
    await expect(linkFor(otherId)).toBeVisible();
    await expect(linkFor(targetId)).toHaveCount(0);

    await page.goto(`${adminReportsPath}?cohort=xyz&reference=${otherId}`);
    await expect(noResults).toBeVisible();
    await expect(cohort.locator("option:checked")).toHaveText(filterMessages.unknownCohort);
    await expect(linkFor(otherId)).toHaveCount(0);

    await page.getByRole("link", { name: filterMessages.reset }).click();
    await expect(page).toHaveURL((url) => url.pathname === adminReportsPath && !url.search);
    await expect(cohort).toHaveValue("");
    await expect(reference).toHaveValue("");
    await expect(noResults).toHaveCount(0);
  } finally {
    await Promise.all([
      ProblemReportModel.deleteMany({ userId: reporterId }),
      UserModel.deleteOne({ _id: adminId, isMockUser: true }),
      setTestCohortStatus(selectedCohort.cohortCode, "active"),
    ]);
  }
});
