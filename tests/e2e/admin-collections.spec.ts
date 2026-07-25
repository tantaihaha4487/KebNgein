import { randomUUID } from "node:crypto";
import { test, expect, type BrowserContext, type Locator } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import {
  createActiveLinkedMember,
  setUserBalance,
  deleteMockUser,
  deleteBillingCycle,
  deleteCollectionsByTitle,
} from "./helpers/billing";

/**
 * Right after a fresh page load/navigation, a button can be present in the
 * SSR HTML before React finishes hydrating its click handler — Playwright's
 * click lands as a no-op in that narrow window. Retries the click until the
 * expected dialog actually opens, instead of failing on a hydration race.
 */
async function clickUntilVisible(trigger: Locator, target: Locator): Promise<void> {
  await expect(async () => {
    await trigger.click();
    await expect(target).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
}

function randomStudentId(): string {
  return Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("");
}

/** A due date comfortably in the future, so payments never render as overdue mid-test. */
function futureDateIso(): string {
  return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function loginAsAdmin(context: BrowserContext): Promise<void> {
  await loginAs(context, {
    email: `e2e-collections-admin-${randomUUID()}@ubu.ac.th`,
    name: "E2E Collections Admin",
    role: "admin",
    status: "active",
  });
}

/**
 * Seeds one active, linked, billable member (directly via DB, no session)
 * so collection-creation flows have a deterministic eligible set to include.
 */
async function seedEligibleMember(fullName: string): Promise<{ email: string; studentId: string }> {
  const studentId = randomStudentId();
  const email = `e2e-collections-member-${randomUUID()}@ubu.ac.th`;
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName });
  await createActiveLinkedMember({ email, name: fullName, studentRecordId });
  return { email, studentId };
}

test.describe("admin billing cycle CRUD", () => {
  test("admin can create, edit, pause, and resume a billing cycle", async ({ page, context }) => {
    await loginAsAdmin(context);
    const name = `E2E Cycle ${randomUUID()}`;

    try {
      await page.goto("/admin/billing-cycles");
      const dialog = page.getByRole("dialog");
      await clickUntilVisible(page.getByRole("button", { name: "สร้างรอบเก็บเงิน" }), dialog);
      await dialog.getByLabel("ชื่อรอบ").fill(name);
      await dialog.getByLabel("หัวข้อรายการเก็บเงิน").fill("E2E Cycle Title");
      await dialog.getByLabel("จำนวนเงินต่อคน (บาท)").fill("50");
      await dialog.getByRole("button", { name: "สร้างรอบเก็บเงิน" }).click();

      await expect(page).toHaveURL(/\/admin\/billing-cycles$/);
      const row = page.locator("tbody tr").filter({ hasText: name });
      await expect(row).toContainText("50.00");
      await expect(row).toContainText("ใช้งานอยู่");

      const editDialog = page.getByRole("dialog");
      await clickUntilVisible(row.getByRole("button", { name: "แก้ไข" }), editDialog);
      await editDialog.getByLabel("จำนวนเงินต่อคน (บาท)").fill("75");
      await editDialog.getByRole("button", { name: "บันทึกการแก้ไข" }).click();

      await expect(page.locator("tbody tr").filter({ hasText: name })).toContainText("75.00");

      const updatedRow = page.locator("tbody tr").filter({ hasText: name });
      const pauseConfirm = page.getByRole("alertdialog");
      await clickUntilVisible(updatedRow.getByRole("button", { name: "หยุดชั่วคราว" }), pauseConfirm);
      await pauseConfirm.getByRole("button", { name: "ยืนยัน" }).click();
      await expect(page.locator("tbody tr").filter({ hasText: name })).toContainText("หยุดชั่วคราว");

      const resumeConfirm = page.getByRole("alertdialog");
      await clickUntilVisible(
        page.locator("tbody tr").filter({ hasText: name }).getByRole("button", { name: "เปิดใช้งาน" }),
        resumeConfirm
      );
      await resumeConfirm.getByRole("button", { name: "ยืนยัน" }).click();
      await expect(page.locator("tbody tr").filter({ hasText: name })).toContainText("ใช้งานอยู่");
    } finally {
      await deleteBillingCycle(name);
    }
  });
});

/**
 * Collection creation (recurring via "run due cycles" or urgent) applies to
 * EVERY currently-eligible member in the shared test DB, not just a test's
 * own seeded fixture — so these tests cannot run concurrently with each
 * other (one test's collection would consume/mutate another's in-flight
 * member's balance). Serialized, and only run on one project.
 */
test.describe.serial("collection creation (shared eligible-member pool)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "collection creation touches the shared global eligible-member pool — run once"
    );
  });

  test("manual 'run due cycles' creates a collection for an already-due cycle", async ({ page, context }) => {
    await loginAsAdmin(context);
    const cycleName = `E2E Due Cycle ${randomUUID()}`;
    const collectionTitle = `E2E Due Cycle Title ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Due Cycle Member");

    try {
      await page.goto("/admin/billing-cycles");
      const dialog = page.getByRole("dialog");
      await clickUntilVisible(page.getByRole("button", { name: "สร้างรอบเก็บเงิน" }), dialog);
      await dialog.getByLabel("ชื่อรอบ").fill(cycleName);
      await dialog.getByLabel("หัวข้อรายการเก็บเงิน").fill(collectionTitle);
      await dialog.getByLabel("จำนวนเงินต่อคน (บาท)").fill("20");
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      await dialog.getByLabel("วันที่เริ่มรอบแรก").fill(yesterday);
      await dialog.getByRole("button", { name: "สร้างรอบเก็บเงิน" }).click();
      await expect(page).toHaveURL(/\/admin\/billing-cycles$/);

      await page.getByRole("button", { name: "รันรอบที่ครบกำหนดตอนนี้" }).click();
      await expect(page).toHaveURL(/[?&]ran=/);

      await page.goto("/admin/collections");
      await expect(page.locator("tbody tr").filter({ hasText: collectionTitle })).toBeVisible();
    } finally {
      await deleteCollectionsByTitle(collectionTitle);
      await deleteBillingCycle(cycleName);
      await deleteMockUser(member.email);
      await deleteStudentRecord(member.studentId);
    }
  });

  test("admin can preview and create an urgent collection", async ({ page, context }) => {
    await loginAsAdmin(context);
    const title = `E2E Urgent ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Urgent Unpaid Member");

    try {
      await page.goto("/admin/collections/new");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("E2E test reason");
      await page.getByLabel("จำนวนเงินต่อคน (บาท)").fill("100");
      // The form defaults the due date to *today*, which parses to midnight and is
      // therefore already past by any afternoon run — the row would render "เกินกำหนด"
      // instead of "ยังไม่จ่าย". Pin a future date so the assertion is time-independent.
      await page.getByLabel("วันครบกำหนด").fill(futureDateIso());
      const confirmDialog = page.getByRole("alertdialog");
      await clickUntilVisible(page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }), confirmDialog);
      await expect(confirmDialog).toContainText("คน");
      await expect(confirmDialog).toContainText(title);

      await confirmDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();

      await expect(page).toHaveURL(/\/admin\/collections\/[a-f0-9]+$/);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      const memberRow = page.locator("tbody tr").filter({ hasText: member.studentId });
      await expect(memberRow).toContainText("ยังไม่จ่าย");
      await expect(memberRow).toContainText("100.00");
    } finally {
      await deleteCollectionsByTitle(title);
      await deleteMockUser(member.email);
      await deleteStudentRecord(member.studentId);
    }
  });

  /**
   * Regression test for the cycleRunKey unique-sparse-index bug (QA_REPORT.md
   * Top Issue #1): every non-recurring (urgent) collection used to get an
   * explicit cycleRunKey of null, and Mongo's sparse index still indexes an
   * explicitly-null field, so only ONE urgent collection could ever exist —
   * every subsequent one 500'd. Deliberately does NOT delete the first
   * collection before creating the second, unlike the test above, since that
   * cleanup-before-next-test pattern is exactly what let the bug hide.
   */
  test("creating a second urgent collection succeeds without deleting the first", async ({ page, context }) => {
    await loginAsAdmin(context);
    const firstTitle = `E2E Urgent First ${randomUUID()}`;
    const secondTitle = `E2E Urgent Second ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Urgent Repeat Member");

    async function createUrgentCollection(title: string): Promise<void> {
      await page.goto("/admin/collections/new");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("E2E repeat-creation regression test");
      await page.getByLabel("จำนวนเงินต่อคน (บาท)").fill("10");
      const confirmDialog = page.getByRole("alertdialog");
      await clickUntilVisible(page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }), confirmDialog);
      await confirmDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();
      await expect(page).toHaveURL(/\/admin\/collections\/[a-f0-9]+$/);
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
    }

    try {
      await createUrgentCollection(firstTitle);
      await createUrgentCollection(secondTitle);

      await page.goto("/admin/collections");
      await expect(page.locator("tbody tr").filter({ hasText: firstTitle })).toBeVisible();
      await expect(page.locator("tbody tr").filter({ hasText: secondTitle })).toBeVisible();
    } finally {
      await deleteCollectionsByTitle(firstTitle);
      await deleteCollectionsByTitle(secondTitle);
      await deleteMockUser(member.email);
      await deleteStudentRecord(member.studentId);
    }
  });

  test("existing credit balance auto-covers the payment as paid_by_credit", async ({ page, context }) => {
    await loginAsAdmin(context);
    const title = `E2E Urgent Credit ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Urgent Credit Member");
    await setUserBalance(member.email, 10000); // 100.00 THB credit

    try {
      await page.goto("/admin/collections/new");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("E2E credit test reason");
      await page.getByLabel("จำนวนเงินต่อคน (บาท)").fill("100");
      const confirmDialog = page.getByRole("alertdialog");
      await clickUntilVisible(page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }), confirmDialog);
      await confirmDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();

      await expect(page).toHaveURL(/\/admin\/collections\/[a-f0-9]+$/);
      const memberRow = page.locator("tbody tr").filter({ hasText: member.studentId });
      await expect(memberRow).toContainText("จ่ายด้วยเครดิต");
    } finally {
      await deleteCollectionsByTitle(title);
      await deleteMockUser(member.email);
      await deleteStudentRecord(member.studentId);
    }
  });
});

test.describe("run-due-cycles cron route", () => {
  test("rejects requests without the correct CRON_SECRET", async ({ request }) => {
    const res = await request.get("/api/cron/run-due-cycles");
    expect(res.status()).toBe(401);
  });

  test("accepts requests with the correct CRON_SECRET", async ({ request }) => {
    const res = await request.get("/api/cron/run-due-cycles", {
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body).toHaveProperty("cyclesEvaluated");
  });
});
