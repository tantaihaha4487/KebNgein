import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { expectCenteredOnboardingPanel } from "./helpers/onboarding-layout";
import { expectDialogFocusContained } from "./helpers/dialog-focus";
import { visibleRecord } from "./helpers/ui";
import {
  connectE2eDb,
  createRandomTestCohort,
  registerTestCohortReservationCleanup,
  randomTestStudentId,
  seedTestReceivingAccount,
  setTestCohortStatus,
} from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteBatchByTitle, deleteMockUser, deleteCollectionsByTitle } from "./helpers/billing";
import { formatAdminDateInputValue } from "@/components/admin/admin-date-format";
import { setDateInput } from "./helpers/date-input";
import {
  CollectionBatchModel,
  CollectionModel,
  PaymentModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";

registerTestCohortReservationCleanup();

function futureDateIso(): string {
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function createMember(cohortCode: string, name: string) {
  const email = `e2e-cohort-member-${randomUUID()}@ubu.ac.th`;
  const studentId = randomTestStudentId(cohortCode);
  const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: name, rosterEmail: email });
  await createActiveLinkedMember({ email, name, studentRecordId });
  return { email, studentId, studentRecordId };
}

async function acceptPdpa(page: import("@playwright/test").Page) {
  await page.goto("/onboarding");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "ยินยอมและดำเนินการต่อ" }).click();
  await expect(page).toHaveURL(/\/onboarding\/student-id$/);
}

test.describe("multi-cohort authorization and workflows", () => {
  test("a Group admin cannot view or update another cohort", async ({ page, context }) => {
    const cohortA = await createRandomTestCohort();
    const cohortB = await createRandomTestCohort();
    await loginAs(context, {
      email: `e2e-group-admin-${randomUUID()}@ubu.ac.th`,
      name: "E2E Group Admin",
      isGroupAdmin: true,
      cohortCode: cohortA.cohortCode,
      status: "active",
    });

    // The (admin) loading boundary streams the shell before notFound() resolves, so the HTTP
    // status stays 200; the denial is the not-found page with none of cohort B's data.
    for (const path of [`/admin/${cohortB.cohortCode}`, `/admin/${cohortB.cohortCode}/payments`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "ไม่พบหน้าที่ต้องการ", level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: "ตรวจสอบสลิป" })).toHaveCount(0);
    }

    const settings = await context.request.post(`/api/admin/${cohortB.cohortCode}/settings`, {
      data: { promptPayId: "0812345678" },
    });
    expect(settings.status()).toBe(404);
  });

  test("a Super admin switches cohorts and stays on the payments page", async ({ page, context }) => {
    const cohortA = await createRandomTestCohort();
    const cohortB = await createRandomTestCohort();
    await loginAs(context, {
      email: `e2e-super-switch-${randomUUID()}@ubu.ac.th`,
      name: "E2E Super Admin",
      isSuperAdmin: true,
      cohortCode: cohortA.cohortCode,
      status: "active",
    });

    await page.goto(`/admin/${cohortA.cohortCode}/payments`);
    const switcher = page.getByRole("button", { name: new RegExp(`^รุ่น ${cohortA.cohortCode}`) });
    // Wait for Base UI's hydrated, closed state before clicking: the server-rendered
    // trigger has no aria-expanded attribute, so this also prevents dropping the click
    // during the short hydration window on mobile.
    await expect(switcher).toHaveAttribute("aria-expanded", "false");
    await switcher.click();
    await expect(switcher).toHaveAttribute("aria-expanded", "true");
    const cohortOption = page.getByRole("menuitem", { name: new RegExp(`รุ่น ${cohortB.cohortCode}`) });
    await expect(cohortOption).toBeVisible();
    await cohortOption.click();

    await expect(page).toHaveURL(new RegExp(`/admin/${cohortB.cohortCode}/payments$`));
    await expect(page.getByRole("heading", { name: "ตรวจสอบสลิป" })).toBeVisible();
  });

  test("cohort manager create, rename, and archive dialogs keep focus contained", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-cohort-dialog-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email: adminEmail, name: "E2E Cohort Dialog Admin", isSuperAdmin: true, status: "active" });
    await page.setViewportSize({ width: 390, height: 844 });

    try {
      await page.goto("/admin/system/cohorts");
      await page.getByRole("button", { name: "สร้างรุ่น" }).click();
      const createDialog = page.getByRole("dialog");
      await expectDialogFocusContained(page, createDialog);
      await page.keyboard.press("Escape");

      const cohortRow = visibleRecord(page, `รุ่น ${cohort.cohortCode}`);
      await expect(cohortRow).toBeVisible();
      await cohortRow.getByRole("button", { name: "เปลี่ยนชื่อ" }).click();
      const renameDialog = page.getByRole("dialog");
      await expectDialogFocusContained(page, renameDialog);
      await page.keyboard.press("Escape");

      await cohortRow.getByRole("button", { name: "ปิดใช้งาน" }).click();
      const archiveDialog = page.getByRole("alertdialog");
      await expect(archiveDialog.getByRole("heading", { name: `ปิดใช้งานรุ่น ${cohort.cohortCode}?` })).toBeVisible();
      await expectDialogFocusContained(page, archiveDialog);
      await page.keyboard.press("Escape");
    } finally {
      await deleteMockUser(adminEmail);
    }
  });

  test("a cross-cohort batch creates locked collections for both cohorts", async ({ page, context, browser }) => {
    test.setTimeout(90_000);
    const cohortA = await createRandomTestCohort();
    const cohortB = await createRandomTestCohort();
    const memberA = await createMember(cohortA.cohortCode, "E2E Batch Member A");
    const memberB = await createMember(cohortB.cohortCode, "E2E Batch Member B");
    const title = `E2E Cross Cohort ${randomUUID()}`;
    const adminEmail = `e2e-batch-super-${randomUUID()}@ubu.ac.th`;
    const groupAdminEmail = `e2e-batch-group-${randomUUID()}@ubu.ac.th`;
    const restoreAccountA = await seedTestReceivingAccount(cohortA.cohortCode);
    const restoreAccountB = await seedTestReceivingAccount(cohortB.cohortCode);

    try {
      await loginAs(context, { email: adminEmail, name: "E2E Batch Super", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/batches/new");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("E2E cross-cohort collection");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("25");
      const dueDate = futureDateIso();
      await setDateInput(page, "วันครบกำหนด", dueDate);
      await expect(page.locator("#batch-due-date-thai"))
        .toContainText(formatAdminDateInputValue(dueDate));
      await expect(page.locator("#batch-due-date-selected")).toHaveCount(0);
      for (const checkbox of await page.getByRole("checkbox").all()) {
        await expect(checkbox).not.toBeChecked();
      }
      await expect(page.getByRole("button", { name: "ตรวจสอบและไปขั้นยืนยัน" })).toBeDisabled();
      const cohortACard = page.locator(`label[for="batch-cohort-${cohortA.cohortCode}"]`);
      const cohortACardBox = await cohortACard.boundingBox();
      expect(cohortACardBox).toBeTruthy();
      await cohortACard.click({ position: { x: cohortACardBox!.width - 8, y: cohortACardBox!.height / 2 } });
      await expect(page.getByRole("checkbox", { name: new RegExp(`รุ่น ${cohortA.cohortCode}`) })).toBeChecked();
      await page.locator(`label[for="batch-cohort-${cohortB.cohortCode}"]`).click();
      const [previewResponse] = await Promise.all([
        page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/admin/system/batches/preview" &&
          response.request().method() === "POST", { timeout: 30_000 }),
        page.getByRole("button", { name: "ตรวจสอบและไปขั้นยืนยัน" }).click(),
      ]);
      expect(previewResponse.status()).toBe(200);

      await expect(page.getByRole("heading", { name: "ตรวจสอบก่อนยืนยัน" })).toBeVisible();
      await expect(page.locator("tbody tr")).toHaveCount(2);
      for (const cohort of [cohortA, cohortB]) {
        const previewRow = page.locator("tbody tr").filter({ hasText: `รุ่น ${cohort.cohortCode}` });
        await expect(previewRow).toContainText("1 คน");
        await expect(previewRow).toContainText("25.00");
      }
      await expect(page.getByRole("button", { name: "ยืนยันสร้างรายการข้ามรุ่น" })).toBeEnabled();
      const [createResponse] = await Promise.all([
        page.waitForResponse((response) =>
          new URL(response.url()).pathname === "/api/admin/system/batches" &&
          response.request().method() === "POST",
        ),
        page.getByRole("button", { name: "ยืนยันสร้างรายการข้ามรุ่น" }).click(),
      ]);
      expect(createResponse.ok()).toBe(true);
      await expect(page.getByText("สร้างรายการข้ามรุ่นเรียบร้อยแล้ว")).toBeVisible();

      await connectE2eDb();
      const batch = await CollectionBatchModel.findOne({ title }).lean();
      expect(batch).toBeTruthy();
      const collections = await CollectionModel.find({ batchId: batch!._id }).lean();
      expect(collections).toHaveLength(2);
      expect(collections.map((collection) => String(collection.groupId)).sort()).toEqual(
        [cohortA.groupId, cohortB.groupId].sort()
      );

      await page.goto(`/admin/${cohortA.cohortCode}`);
      if ((page.viewportSize()?.width ?? 1280) < 1024) {
        // Informational collection counts were removed from the work queue; the cohort's
        // collection list below verifies the batch row.
        await expect(page.getByText("ไม่มีงานค้าง", { exact: true })).toBeVisible();
      } else {
        const progressCard = page
          .getByRole("heading", { name: "ความคืบหน้าการเก็บเงิน" })
          .locator("xpath=ancestor::div[@data-slot='card'][1]");
        const progressLink = progressCard.locator("a").filter({ hasText: title });
        await expect(progressLink).toBeVisible();
        const visibleProgressLabel = (await progressLink.innerText()).replace(/\s+/g, " ").trim();
        const visibleLabelPattern = new RegExp(`^${escapeRegExp(visibleProgressLabel)}`);
        await expect(progressLink).toHaveAccessibleName(visibleLabelPattern);
      }

      for (const cohort of [cohortA, cohortB]) {
        await page.goto(`/admin/${cohort.cohortCode}/collections`);
        const row = visibleRecord(page, title);
        await expect(row).toBeVisible();
        await expect(row.getByText("ข้ามรุ่น", { exact: true })).toBeVisible();
        await expect(row.getByRole("button", { name: /แก้ไข|ยกเลิก/ })).toHaveCount(0);
      }

      const groupAdminContext = await browser.newContext();
      try {
        await loginAs(groupAdminContext, {
          email: groupAdminEmail,
          name: "E2E Cohort A Admin",
          isGroupAdmin: true,
          cohortCode: cohortA.cohortCode,
          status: "active",
        });
        const groupAdminPage = await groupAdminContext.newPage();
        await groupAdminPage.goto(`/admin/${cohortA.cohortCode}/collections`);
        const row = visibleRecord(groupAdminPage, title);
        await expect(row.getByText("ข้ามรุ่น", { exact: true })).toBeVisible();
        await expect(row.getByRole("button", { name: /แก้ไข|ยกเลิก/ })).toHaveCount(0);
        const detailHref = await row.getByRole("link", { name: title }).getAttribute("href");
        await groupAdminPage.goto(detailHref!);
        await expect(groupAdminPage.getByText("แก้ไขหรือยกเลิกได้เฉพาะซูเปอร์แอดมิน")).toBeVisible();
        await expect(groupAdminPage.locator("main").getByRole("button", { name: /แก้ไข|ยกเลิก/ })).toHaveCount(0);
      } finally {
        await groupAdminContext.close();
      }
    } finally {
      await Promise.all([restoreAccountA(), restoreAccountB()]);
      await deleteBatchByTitle(title);
      await deleteMockUser(adminEmail);
      await deleteMockUser(groupAdminEmail);
      await deleteMockUser(memberA.email);
      await deleteMockUser(memberB.email);
      await deleteStudentRecord(memberA.studentId);
      await deleteStudentRecord(memberB.studentId);
    }
  });

  test("moving a student with an unpaid payment shows the blocker and is rejected", async ({ page, context }) => {
    const cohortA = await createRandomTestCohort();
    const cohortB = await createRandomTestCohort();
    const memberFixture = await createMember(cohortA.cohortCode, "E2E Move Blocked Member");
    const collectionTitle = `E2E Move Blocker ${randomUUID()}`;

    try {
      await connectE2eDb();
      const member = await UserModel.findOne({ email: memberFixture.email }).lean();
      const groupId = new mongoose.Types.ObjectId(cohortA.groupId);
      const studentRecordId = new mongoose.Types.ObjectId(memberFixture.studentRecordId);
      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title: collectionTitle,
        amountPerMemberSatang: 5000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{
          userId: member!._id,
          studentRecordId,
          studentId: memberFixture.studentId,
          name: "E2E Move Blocked Member",
        }],
      });
      await PaymentModel.create({
        groupId,
        collectionId: collection._id,
        userId: member!._id,
        studentRecordId,
        originalAmountSatang: 5000,
        netAmountDueSatang: 5000,
        status: "unpaid",
      });

      await loginAs(context, {
        email: `e2e-move-super-${randomUUID()}@ubu.ac.th`,
        name: "E2E Move Super Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto(`/admin/system/students?cohort=${cohortA.cohortCode}`);
      const row = visibleRecord(page, memberFixture.studentId);
      await expect(row).toBeVisible();
      const manageButton = row.getByRole("button", { name: "จัดการ E2E Move Blocked Member" });
      if (await manageButton.count()) {
        await manageButton.click();
        await page.getByRole("menuitem", { name: "ย้ายรุ่น", exact: true }).click();
      } else {
        await row.getByRole("button", { name: "ย้ายรุ่น" }).click();
      }

      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("รุ่นปลายทาง").selectOption(cohortB.groupId);
      await dialog.getByRole("button", { name: "ตรวจสอบเงื่อนไข" }).click();
      await expect(dialog.getByText(collectionTitle)).toBeVisible();
      await expect(dialog.getByText("ยังย้ายไม่ได้ แก้รายการค้างด้านบนก่อน")).toBeVisible();
      await expect(dialog.getByRole("button", { name: "ยืนยันการย้าย" })).toBeDisabled();

      const response = await context.request.post(
        `/api/admin/system/students/${memberFixture.studentRecordId}/move`,
        { data: { targetGroupId: cohortB.groupId } }
      );
      expect(response.status()).toBe(409);
      expect((await response.json()).error).toContain("ยังไม่ชำระหรือรอตรวจสอบ");
      const record = await StudentRecordModel.findById(memberFixture.studentRecordId).lean();
      expect(String(record?.groupId)).toBe(cohortA.groupId);
    } finally {
      await deleteCollectionsByTitle(collectionTitle);
      await deleteMockUser(memberFixture.email);
      await deleteStudentRecord(memberFixture.studentId);
    }
  });

  test("onboarding is blocked when the matched Student Record belongs to an archived cohort", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const email = `e2e-closed-onboarding-${randomUUID()}@ubu.ac.th`;
    const studentId = randomTestStudentId(cohort.cohortCode);
    await createAvailableStudentRecord({ studentId, fullName: "E2E Archived Cohort Student" });

    try {
      await loginAs(context, {
        email,
        name: "E2E Closed Cohort",
        cohortCode: cohort.cohortCode,
        status: "onboarding",
      });
      // After loginAs: its cohort fixture upsert resets the cohort to active.
      await setTestCohortStatus(cohort.cohortCode, "archived");
      await acceptPdpa(page);
      await page.getByLabel("รหัสนักศึกษา").fill(studentId);
      await page.getByRole("button", { name: "ถัดไป" }).click();

      await expect(page).toHaveURL(/\/onboarding\/cohort-closed$/);
      await expect(page.getByRole("heading", { name: "รุ่นนี้ปิดการใช้งานแล้ว" })).toBeVisible();
      await expectCenteredOnboardingPanel(page);
      await expect(page.getByText("หากข้อมูลคลาดเคลื่อน ติดต่อแอดมินรุ่น", { exact: true })).toBeVisible();
      await connectE2eDb();
      const user = await UserModel.findOne({ email }).lean();
      const record = await StudentRecordModel.findOne({ studentId }).lean();
      expect(user?.status).toBe("onboarding");
      expect(user?.studentRecordId).toBeNull();
      expect(record?.status).toBe("available");
    } finally {
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });

  test("admin navigation and cohort switcher fit a 390px viewport without page overflow", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    await loginAs(context, {
      email: `e2e-cohort-mobile-${randomUUID()}@ubu.ac.th`,
      name: "E2E Mobile Super Admin",
      isSuperAdmin: true,
      cohortCode: cohort.cohortCode,
      status: "active",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/admin/${cohort.cohortCode}/payments`);

    await expect(page.getByRole("navigation", { name: "เมนูรุ่น" })).toBeVisible();
    // Inside a cohort a Super admin gets one nav row, not the cohort and system menus stacked.
    await expect(page.getByRole("navigation", { name: "เมนูระบบ" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: new RegExp(`^รุ่น ${cohort.cohortCode}`) })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
