import { randomUUID } from "node:crypto";
import { test, expect, type BrowserContext } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { expectDialogFocusContained } from "./helpers/dialog-focus";
import { setDateInput } from "./helpers/date-input";
import { clickUntilVisible, visibleRecord } from "./helpers/ui";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import {
  createActiveLinkedMember,
  setUserBalance,
  deleteMockUser,
  deleteBillingCycle,
  deleteCollectionsByTitle,
} from "./helpers/billing";
import { ensureTestCohort, randomTestCohortCode, randomTestStudentId, seedTestReceivingAccount } from "./helpers/db";
import { getEligibleMembers } from "@/lib/billing/collection-snapshot";

function randomStudentId(): string {
  return randomTestStudentId();
}

/** A due date comfortably in the future, so payments never render as overdue mid-test. */
function futureDateIso(): string {
  return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function loginAsAdmin(context: BrowserContext, cohortCode: string): Promise<void> {
  await loginAs(context, {
    email: `e2e-collections-admin-${randomUUID()}@ubu.ac.th`,
    name: "E2E Collections Admin",
    isGroupAdmin: true,
    cohortCode,
    status: "active",
  });
}

/**
 * Seeds one active, linked, billable member (directly via DB, no session)
 * so collection-creation flows have a deterministic eligible set to include.
 */
async function seedEligibleMember(fullName: string): Promise<{ email: string; studentId: string; cohortCode: string }> {
  const studentId = randomStudentId();
  const email = `e2e-collections-member-${randomUUID()}@ubu.ac.th`;
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName });
  await createActiveLinkedMember({ email, name: fullName, studentRecordId });
  return { email, studentId, cohortCode: studentId.slice(0, 2) };
}

test.describe("admin billing cycle CRUD", () => {
  test("admin can create, edit, pause, and resume a billing cycle", async ({ page, context }, testInfo) => {
    // The first form submission can compile the billing API and collection page in next dev.
    test.setTimeout(90_000);
    const cohortCode = randomTestCohortCode();
    await loginAsAdmin(context, cohortCode);
    const name = `E2E Cycle ${randomUUID()}`;

    try {
      await page.goto(`/admin/${cohortCode}/collections/new?type=recurring`);
      await page.getByLabel("ชื่อรอบ").fill(name);
      await page.getByLabel("หัวข้อรายการเก็บเงิน").fill("E2E Cycle Title");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("50");
      await setDateInput(page, "วันที่เริ่มรอบแรก", "2027-01-15");
      const dateGroup = page.getByRole("group", { name: "วันที่" });
      const daySelect = dateGroup.locator('[data-date-part="day"]');
      await expect(daySelect).toHaveAccessibleName("วันที่เริ่มรอบแรก");
      await expect(daySelect).toHaveAttribute("aria-describedby", /cycle-start-date-thai/);
      await expect(dateGroup.getByLabel("เดือน")).toHaveAttribute("aria-describedby", /cycle-start-date-thai/);
      await expect(dateGroup.getByRole("combobox", { name: "ปี พ.ศ." })).toHaveAttribute("aria-describedby", /cycle-start-date-thai/);
      const thaiStartDate = new Intl.DateTimeFormat("th-TH", { timeZone: "UTC", dateStyle: "full" })
        .format(new Date("2027-01-15T12:00:00Z"));
      await expect(page.locator("#cycle-start-date-thai")).toHaveText(thaiStartDate);
      await expect(page.locator("#cycle-start-date-year")).toHaveValue("2027");
      await expect(page.locator("#cycle-start-date-year option:checked")).toHaveText("2570");
      await page.getByRole("button", { name: "สร้างรอบเก็บเงิน" }).click();

      await expect(page).toHaveURL(new RegExp(`/admin/${cohortCode}/collections$`));
      if (testInfo.project.name === "desktop-chromium") {
        await expect(page.getByRole("region", { name: "ตารางรอบเก็บเงินประจำ" })).toHaveCount(1);
      }
      const row = visibleRecord(page, name);
      await expect(row).toContainText("50.00");
      await expect(row).toContainText("ใช้งานอยู่");

      const editDialog = page.getByRole("dialog");
      await clickUntilVisible(row.getByRole("button", { name: "แก้ไข" }), editDialog);
      await expectDialogFocusContained(page, editDialog);
      await editDialog.getByLabel("จำนวนเงินต่อคน (฿)").fill("75");
      await editDialog.getByRole("button", { name: "บันทึกการแก้ไข" }).click();

      await expect(visibleRecord(page, name)).toContainText("75.00");

      const updatedRow = visibleRecord(page, name);
      const pauseConfirm = page.getByRole("alertdialog");
      const pauseButton = updatedRow.getByRole("button", { name: "หยุดชั่วคราว" });
      await expect(pauseButton).not.toHaveClass(/bg-destructive/);
      await clickUntilVisible(pauseButton, pauseConfirm);
      await expect(pauseConfirm).toContainText("ระบบจะไม่สร้างรายการเก็บเงินใหม่จากรอบนี้จนกว่าจะเปิดใช้งานอีกครั้ง");
      const cancelPause = pauseConfirm.getByRole("button", { name: "ยกเลิก" });
      await expect(cancelPause).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(pauseConfirm.getByRole("button", { name: "ยืนยัน" })).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(cancelPause).toBeFocused();
      await expectDialogFocusContained(page, pauseConfirm);
      await pauseConfirm.getByRole("button", { name: "ยืนยัน" }).click();
      await expect(visibleRecord(page, name)).toContainText("หยุดชั่วคราว");

      const resumeConfirm = page.getByRole("alertdialog");
      await clickUntilVisible(
        visibleRecord(page, name).getByRole("button", { name: "เปิดใช้งาน" }),
        resumeConfirm
      );
      await expectDialogFocusContained(page, resumeConfirm);
      await resumeConfirm.getByRole("button", { name: "ยืนยัน" }).click();
      await expect(visibleRecord(page, name)).toContainText("ใช้งานอยู่");
    } finally {
      await deleteBillingCycle(name);
    }
  });
});

test("urgent collection amount errors are shown inline and focus the field", async ({ page, context }) => {
  const email = `e2e-invalid-amount-admin-${randomUUID()}@ubu.ac.th`;
  const cohortCode = randomTestCohortCode();
  await loginAs(context, { email, name: "E2E Amount Admin", isSuperAdmin: true, cohortCode, status: "active" });

  try {
    await page.goto(`/admin/${cohortCode}/collections/new`);
    await page.getByLabel("หัวข้อรายการ").fill("E2E Invalid Amount");
    await page.getByLabel("เหตุผล").fill("ทดสอบข้อความแจ้งข้อผิดพลาด");
    const amount = page.getByLabel("จำนวนเงินต่อคน (฿)");
    await amount.fill("0");
    await expect(page.locator("#urgent-due-date-thai")).toBeVisible();
    await expect(page.locator("#urgent-due-date-selected")).toHaveCount(0);
    await page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }).click();

    await expect(amount).toHaveAttribute("aria-invalid", "true");
    await expect(amount).toBeFocused();
    await expect(page.locator("#urgent-amount-error")).toContainText("กรุณากรอกจำนวนเงินต่อคนมากกว่า 0 บาท");
  } finally {
    await deleteMockUser(email);
  }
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
    const cycleName = `E2E Due Cycle ${randomUUID()}`;
    const collectionTitle = `E2E Due Cycle Title ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Due Cycle Member");
    await loginAsAdmin(context, member.cohortCode);

    try {
      await page.goto(`/admin/${member.cohortCode}/collections/new?type=recurring`);
      await page.getByLabel("ชื่อรอบ").fill(cycleName);
      await page.getByLabel("หัวข้อรายการเก็บเงิน").fill(collectionTitle);
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("20");
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      await setDateInput(page, "วันที่เริ่มรอบแรก", yesterday);
      await page.getByRole("button", { name: "สร้างรอบเก็บเงิน" }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${member.cohortCode}/collections$`));

      await page.getByRole("button", { name: "รันรอบที่ครบกำหนดตอนนี้" }).click();
      // The run-due redirect lands back on the merged page, whose lower table already
      // lists the collection it just generated — no second navigation needed.
      await expect(page).toHaveURL(/[?&]ran=/);
      await expect(visibleRecord(page, collectionTitle)).toBeVisible();
    } finally {
      await deleteCollectionsByTitle(collectionTitle);
      await deleteBillingCycle(cycleName);
      await deleteMockUser(member.email);
      await deleteStudentRecord(member.studentId);
    }
  });

  test("admin can preview and create an urgent collection", async ({ page, context }) => {
    const title = `E2E Urgent ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Urgent Unpaid Member");
    const groupId = await ensureTestCohort(member.cohortCode);
    await loginAsAdmin(context, member.cohortCode);
    const expectedMemberCount = (await getEligibleMembers(groupId)).length;
    const restoreReceivingAccount = await seedTestReceivingAccount(member.cohortCode);

    try {
      await page.goto(`/admin/${member.cohortCode}/collections/new`);
      await page.waitForLoadState("networkidle");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("E2E test reason");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("100");
      await expect(page.locator("[data-expected-member-count]")).toHaveAttribute("data-expected-member-count", String(expectedMemberCount));
      await expect(page.locator("[data-expected-member-count]")).toHaveAttribute("data-expected-total-satang", String(expectedMemberCount * 10_000));
      // The form defaults the due date to *today*, which parses to midnight and is
      // therefore already past by any afternoon run — the row would render "เกินกำหนด"
      // instead of "ยังไม่จ่าย". Pin a future date so the assertion is time-independent.
      const dueDate = futureDateIso();
      await setDateInput(page, "วันครบกำหนด", dueDate);
      const dueDateInThai = new Intl.DateTimeFormat("th-TH", {
        timeZone: "UTC",
        dateStyle: "full",
      }).format(new Date(`${dueDate}T12:00:00Z`));
      await expect(page.locator("#urgent-due-date-thai")).toHaveText(dueDateInThai);
      await expect(page.getByText(dueDateInThai, { exact: true })).toHaveCount(1);
      const confirmDialog = page.getByRole("alertdialog");
      await clickUntilVisible(page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }), confirmDialog);
      await expect(confirmDialog).toContainText("คน");
      await expect(confirmDialog).toContainText(title);

      await confirmDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();

      // Creating bills every eligible member, then dev-compiles the detail route — see smoke.spec.ts.
      await expect(page).toHaveURL(new RegExp(`/admin/${member.cohortCode}/collections/[a-f0-9]+$`), { timeout: 30_000 });
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      const memberRow = visibleRecord(page, member.studentId);
      await expect(memberRow).toContainText("ยังไม่จ่าย");
      await expect(memberRow).toContainText("100.00");
    } finally {
      await restoreReceivingAccount();
      await deleteCollectionsByTitle(title);
      await deleteMockUser(member.email);
      await deleteStudentRecord(member.studentId);
    }
  });

  /**
   * Keep both urgent collections present. An explicit null cycleRunKey once
   * made them conflict under the unique sparse index.
   */
  test("creating a second urgent collection succeeds without deleting the first", async ({ page, context }) => {
    const firstTitle = `E2E Urgent First ${randomUUID()}`;
    const secondTitle = `E2E Urgent Second ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Urgent Repeat Member");
    await loginAsAdmin(context, member.cohortCode);

    const restoreReceivingAccount = await seedTestReceivingAccount(member.cohortCode);

    async function createUrgentCollection(title: string): Promise<void> {
      await page.goto(`/admin/${member.cohortCode}/collections/new`);
      await page.waitForLoadState("networkidle");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("E2E repeat-creation regression test");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("10");
      const confirmDialog = page.getByRole("alertdialog");
      await clickUntilVisible(page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }), confirmDialog);
      await confirmDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();
      // Creating bills every eligible member, then dev-compiles the detail route — see smoke.spec.ts.
      await expect(page).toHaveURL(new RegExp(`/admin/${member.cohortCode}/collections/[a-f0-9]+$`), { timeout: 30_000 });
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
    }

    try {
      await createUrgentCollection(firstTitle);
      await createUrgentCollection(secondTitle);

      await page.goto(`/admin/${member.cohortCode}/collections`);
      await expect(page.getByRole("region", { name: "ตารางรายการเก็บเงิน" })).toHaveCount(1);
      await expect(visibleRecord(page, firstTitle)).toBeVisible();
      await expect(visibleRecord(page, secondTitle)).toBeVisible();
    } finally {
      await restoreReceivingAccount();
      await deleteCollectionsByTitle(firstTitle);
      await deleteCollectionsByTitle(secondTitle);
      await deleteMockUser(member.email);
      await deleteStudentRecord(member.studentId);
    }
  });

  test("existing credit balance auto-covers the payment as paid_by_credit", async ({ page, context }) => {
    const title = `E2E Urgent Credit ${randomUUID()}`;
    const member = await seedEligibleMember("E2E Urgent Credit Member");
    await loginAsAdmin(context, member.cohortCode);
    await setUserBalance(member.email, 10000); // 100.00 THB credit
    const restoreReceivingAccount = await seedTestReceivingAccount(member.cohortCode);

    try {
      await page.goto(`/admin/${member.cohortCode}/collections/new`);
      await page.waitForLoadState("networkidle");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("E2E credit test reason");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("100");
      const confirmDialog = page.getByRole("alertdialog");
      await clickUntilVisible(page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }), confirmDialog);
      await confirmDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();

      // Creating bills every eligible member, then dev-compiles the detail route — see smoke.spec.ts.
      await expect(page).toHaveURL(new RegExp(`/admin/${member.cohortCode}/collections/[a-f0-9]+$`), { timeout: 30_000 });
      const memberRow = visibleRecord(page, member.studentId);
      await expect(memberRow).toContainText("จ่ายด้วยเครดิต");
    } finally {
      await restoreReceivingAccount();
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
