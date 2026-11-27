import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { CollectionModel, UserModel } from "@/lib/db/models";
import { deleteMockUser } from "./helpers/billing";
import { createRandomTestCohort, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

type RouteDestination = {
  label: string;
  href: string;
  heading: string | RegExp;
};

function routePattern(href: string): RegExp {
  const escaped = href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${escaped}/?$`);
}

async function clickNavigationDestination(
  page: Page,
  testInfo: TestInfo,
  origin: string,
  navigationName: "เมนูรุ่น" | "เมนูระบบ",
  destination: RouteDestination,
): Promise<void> {
  await page.goto(origin);
  const navigation = page.getByRole("navigation", { name: navigationName });
  let link: Locator;

  if (testInfo.project.name === "mobile-chromium") {
    const trigger = navigation.getByRole("button");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
    link = page.getByRole("menuitem").filter({ hasText: destination.label });
  } else {
    link = navigation.getByRole("link").filter({ hasText: destination.label });
  }

  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", destination.href);
  await link.click();
  await expect(page).toHaveURL(routePattern(destination.href));
  await expect(page.getByRole("heading", { name: destination.heading, level: 1 })).toBeVisible();
}

test.describe("QA: dashboard and system route-link coverage", () => {
  test("opens every safe rendered cohort-dashboard link and cohort navigation destination", async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(180_000);
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-dashboard-links-${randomUUID()}@ubu.ac.th`;
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const collectionTitle = `E2E dashboard link ${randomUUID()}`;
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: collectionTitle,
      reason: "รายการทดสอบลิงก์จากแดชบอร์ด",
      amountPerMemberSatang: 10_000,
      dueDate: new Date(Date.now() - 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [],
    });
    const dashboardUrl = `/admin/${cohort.cohortCode}`;
    const collectionDetailUrl = `${dashboardUrl}/collections/${collection._id}`;

    const dashboardLinks: Array<RouteDestination & { name: string | RegExp }> = [
      { href: "/admin", label: "ทุกรุ่น", name: "ทุกรุ่น", heading: "ภาพรวมทุกรุ่น" },
      {
        href: `${dashboardUrl}/collections/new`,
        label: "สร้างรายการเก็บเงิน",
        name: "สร้างรายการเก็บเงิน",
        heading: "สร้างรายการเก็บเงิน",
      },
      {
        href: `${dashboardUrl}/collections#billing-cycles`,
        label: "รอบเก็บเงินประจำ",
        name: "รอบเก็บเงินประจำ",
        heading: "รายการเก็บเงิน",
      },
      {
        href: "/admin/system/students",
        label: "จัดการนักศึกษาทั้งหมด",
        name: "จัดการนักศึกษาทั้งหมด",
        heading: "นักศึกษาทุกรุ่น",
      },
      {
        href: `${dashboardUrl}/payments?status=pending_review`,
        label: "สลิปรอตรวจสอบ",
        name: /สลิปรอตรวจสอบ/,
        heading: "ตรวจสอบสลิป",
      },
      {
        href: `${dashboardUrl}/notifications?status=failed`,
        label: "แจ้งเตือนล้มเหลว",
        name: /แจ้งเตือนล้มเหลว/,
        heading: "บันทึกการแจ้งเตือน",
      },
      {
        href: `${dashboardUrl}/members`,
        label: "ยอดคงเหลือไม่ตรงกับประวัติ",
        name: /ยอดคงเหลือไม่ตรงกับประวัติ/,
        heading: "สมาชิก",
      },
      {
        href: `${dashboardUrl}/settings#settings-promptpay`,
        label: "ตั้งค่าช่องทางรับเงิน",
        name: "ตั้งค่าช่องทางรับเงิน",
        heading: "ตั้งค่ารุ่น",
      },
      {
        href: collectionDetailUrl,
        label: collectionTitle,
        name: new RegExp(collectionTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
        heading: collectionTitle,
      },
    ];

    const cohortNavigation: RouteDestination[] = [
      { href: "/admin", label: "กลับไปทุกรุ่น", heading: "ภาพรวมทุกรุ่น" },
      { href: dashboardUrl, label: "แดชบอร์ด", heading: "แดชบอร์ด" },
      {
        href: `${dashboardUrl}/payments?status=pending_review`,
        label: "ตรวจสอบสลิป",
        heading: "ตรวจสอบสลิป",
      },
      { href: `${dashboardUrl}/collections`, label: "รายการเก็บเงิน", heading: "รายการเก็บเงิน" },
      { href: `${dashboardUrl}/balance`, label: "เงินกองกลาง", heading: "เงินกองกลาง" },
      { href: `${dashboardUrl}/members`, label: "สมาชิก", heading: "สมาชิก" },
      { href: `${dashboardUrl}/students`, label: "รายชื่อนักศึกษา", heading: "นักศึกษา" },
      { href: `${dashboardUrl}/notifications`, label: "การแจ้งเตือน", heading: "บันทึกการแจ้งเตือน" },
      { href: `${dashboardUrl}/settings`, label: "ตั้งค่ารุ่น", heading: "ตั้งค่ารุ่น" },
    ];

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E Dashboard Route Links",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });

      // Wait for the client shell to hydrate before clicking Next links. A commit
      // can expose the server HTML while the Link handlers are still absent.
      await page.goto(dashboardUrl);
      await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible();

      const charts = page.locator("#admin-dashboard-charts");
      if (testInfo.project.name === "mobile-chromium") {
        const chartsToggle = page.locator('button[aria-controls="admin-dashboard-charts"]');
        await expect(chartsToggle).toHaveAttribute("aria-expanded", "false");
        await chartsToggle.click();
        await expect(chartsToggle).toHaveAttribute("aria-expanded", "true");
      }
      const collectionProgressLink = charts.getByRole("link", { name: collectionTitle });
      await expect(collectionProgressLink).toBeVisible();
      await expect(collectionProgressLink).toHaveAttribute("href", collectionDetailUrl);

      const renderedMainHrefs = await page.locator("main a").evaluateAll((anchors) => (
        anchors
          .map((anchor) => anchor.getAttribute("href"))
          .filter((href): href is string => href !== null)
      ));
      expect(renderedMainHrefs).toHaveLength(dashboardLinks.length);
      expect(new Set(renderedMainHrefs)).toEqual(new Set(dashboardLinks.map((link) => link.href)));

      for (const destination of dashboardLinks) {
        await page.goto(dashboardUrl);
        if (testInfo.project.name === "mobile-chromium" && destination.href === collectionDetailUrl) {
          const chartsToggle = page.locator('button[aria-controls="admin-dashboard-charts"]');
          await expect(chartsToggle).toHaveAttribute("aria-expanded", "false");
          await chartsToggle.click();
          await expect(chartsToggle).toHaveAttribute("aria-expanded", "true");
        }
        const link = page.locator("main").getByRole("link", { name: destination.name });
        await expect(link).toHaveCount(1);
        await expect(link).toBeVisible();
        await expect(link).toHaveAttribute("href", destination.href);
        await link.click();
        await expect(page).toHaveURL(routePattern(destination.href));
        await expect(page.getByRole("heading", { name: destination.heading, level: 1 })).toBeVisible();
      }

      for (const destination of cohortNavigation) {
        await clickNavigationDestination(page, testInfo, dashboardUrl, "เมนูรุ่น", destination);
      }
    } finally {
      await CollectionModel.deleteOne({ _id: collection._id, groupId });
      await deleteMockUser(adminEmail);
    }
  });

  test("opens the system overview work queue, active cohort row, and every system navigation destination", async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(180_000);
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-system-links-${randomUUID()}@ubu.ac.th`;
    const pendingEmail = `e2e-system-links-pending-${randomUUID()}@ubu.ac.th`;
    const pendingUser = await UserModel.create({
      googleId: `mock-${pendingEmail}`,
      email: pendingEmail,
      name: "E2E System Route Link Pending",
      status: "pending",
      isMockUser: true,
    });

    const systemNavigation: RouteDestination[] = [
      { href: "/admin", label: "ภาพรวมทุกรุ่น", heading: "ภาพรวมทุกรุ่น" },
      { href: "/admin/system/pending", label: "คำขอรอตรวจสอบ", heading: "คิวผู้ใช้รอตรวจสอบ" },
      { href: "/admin/system/cohorts", label: "จัดการรุ่น", heading: "จัดการรุ่น" },
      { href: "/admin/system/students", label: "นักศึกษาทั้งหมด", heading: "นักศึกษาทุกรุ่น" },
      { href: "/admin/system/batches", label: "เรียกเงินข้ามรุ่น", heading: "รายการเก็บเงินข้ามรุ่น" },
      { href: "/admin/system/admins", label: "แอดมิน", heading: "จัดการผู้ดูแล" },
      { href: "/admin/system/settings", label: "ตั้งค่าระบบ", heading: "ตั้งค่าระบบ" },
    ];

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E System Route Links",
        isSuperAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });

      await page.goto("/admin");
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", level: 1 })).toBeVisible();

      const overview = page.locator("main");
      const pendingLink = overview.locator('a[href="/admin/system/pending"]');
      await expect(pendingLink).toHaveCount(1);
      await expect(pendingLink).toContainText("คำขอผู้ใช้รอตรวจสอบ");
      await expect(pendingLink).toHaveAttribute("href", "/admin/system/pending");
      await pendingLink.click();
      await expect(page).toHaveURL(routePattern("/admin/system/pending"));
      await expect(page.getByRole("heading", { name: "คิวผู้ใช้รอตรวจสอบ", level: 1 })).toBeVisible();

      await page.goto("/admin");
      const cohortLink = overview.locator(`a[href="/admin/${cohort.cohortCode}"]:visible`);
      await expect(cohortLink).toHaveCount(1);
      await expect(cohortLink).toHaveAttribute("href", `/admin/${cohort.cohortCode}`);
      await cohortLink.click();
      await expect(page).toHaveURL(routePattern(`/admin/${cohort.cohortCode}`));
      await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible();

      for (const destination of systemNavigation) {
        await clickNavigationDestination(page, testInfo, "/admin", "เมนูระบบ", destination);
      }
    } finally {
      await UserModel.deleteOne({ _id: pendingUser._id, email: pendingEmail, isMockUser: true });
      await deleteMockUser(adminEmail);
    }
  });
});
