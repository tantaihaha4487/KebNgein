import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { expect, test } from "@playwright/test";
import {
  AppSettingsModel,
  APP_SETTINGS_ID,
  AuditLogModel,
  CohortGroupModel,
  CollectionBatchModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createActiveLinkedMember, deleteBatchByTitle, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { setDateInput } from "./helpers/date-input";
import { loginAs } from "./helpers/login";
import { visibleRecord } from "./helpers/ui";

registerTestCohortReservationCleanup();

function futureDateIso(): string {
  return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function findMissingCohortCode(): Promise<string | null> {
  await connectE2eDb();
  const candidates = Array.from({ length: 100 }, (_, index) => String(index).padStart(2, "0"));
  const existing = new Set(await CohortGroupModel.distinct("cohortCode", { cohortCode: { $in: candidates } }));
  return candidates.find((code) => !existing.has(code)) ?? null;
}

async function deleteOwnedCohorts(groupIds: string[]): Promise<void> {
  await connectE2eDb();
  const ids = groupIds.map((groupId) => new Types.ObjectId(groupId));
  await AuditLogModel.deleteMany({ groupId: { $in: ids } });
  await CohortGroupModel.deleteMany({ _id: { $in: ids } });
}

type SystemSettingsSnapshot = {
  exists: boolean;
  emailSendingEnabled: boolean;
  ocrEnabled: boolean;
  automaticCyclesEnabled: boolean;
  appDisplayName: string;
  supportContact: string;
  updatedBy: string | null;
};

async function snapshotSystemSettings(): Promise<SystemSettingsSnapshot> {
  await connectE2eDb();
  const settings = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
  return {
    exists: Boolean(settings),
    emailSendingEnabled: settings?.emailSendingEnabled ?? false,
    ocrEnabled: settings?.ocrEnabled ?? true,
    automaticCyclesEnabled: settings?.automaticCyclesEnabled ?? true,
    appDisplayName: settings?.appDisplayName ?? "KebNgein",
    supportContact: settings?.supportContact ?? "",
    updatedBy: settings?.updatedBy ? String(settings.updatedBy) : null,
  };
}

async function restoreSystemSettings(snapshot: SystemSettingsSnapshot): Promise<void> {
  await connectE2eDb();
  if (!snapshot.exists) {
    await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
    return;
  }
  await AppSettingsModel.updateOne(
    { _id: APP_SETTINGS_ID },
    {
      $set: {
        emailSendingEnabled: snapshot.emailSendingEnabled,
        ocrEnabled: snapshot.ocrEnabled,
        automaticCyclesEnabled: snapshot.automaticCyclesEnabled,
        appDisplayName: snapshot.appDisplayName,
        supportContact: snapshot.supportContact,
        updatedBy: snapshot.updatedBy,
      },
    },
    { upsert: true },
  );
}

test.describe("QA: final system-admin coverage gaps", () => {
  test.describe.configure({ mode: "serial" });

  test("SYS-01: opens the pending queue and missing-cohort recovery link", async ({ page, context }) => {
    test.setTimeout(90_000);
    const missingCode = await findMissingCohortCode();
    test.skip(!missingCode, "The isolated E2E database has a cohort for every two-digit prefix");
    if (!missingCode) return;

    const token = randomUUID();
    const pendingEmail = `e2e-qa-system-missing-cohort-${token}@ubu.ac.th`;
    const pendingName = "E2E Missing Cohort Pending User";
    const submittedStudentId = randomTestStudentId(missingCode);

    try {
      await connectE2eDb();
      await UserModel.create({
        googleId: `mock-${pendingEmail}`,
        email: pendingEmail,
        name: pendingName,
        emailVerified: true,
        status: "pending",
        isSuperAdmin: false,
        superAdminSource: null,
        isGroupAdmin: false,
        groupId: null,
        studentRecordId: null,
        submittedStudentId,
        submittedCohortCode: missingCode,
        isMockUser: true,
      });
      await loginAs(context, {
        email: `e2e-qa-system-overview-${token}@ubu.ac.th`,
        name: "E2E System Overview Admin",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });

      await page.goto("/admin", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", exact: true })).toBeVisible();
      const queueLink = page.locator("main").getByRole("link", { name: /คำขอผู้ใช้รอตรวจสอบ/ });
      await expect(queueLink).toHaveAttribute("href", "/admin/system/pending");
      await queueLink.click();

      await expect(page).toHaveURL(/\/admin\/system\/pending\/?$/);
      const request = visibleRecord(page, pendingEmail);
      await expect(request).toBeVisible();
      await expect(request).toContainText(`ยังไม่มีรุ่น ${missingCode}`);
      const createCohortLink = request.getByRole("link", { name: "สร้างรุ่น", exact: true });
      await expect(createCohortLink).toHaveAttribute("href", "/admin/system/cohorts");
      await createCohortLink.click();
      await expect(page).toHaveURL(/\/admin\/system\/cohorts\/?$/);
      await expect(page.getByRole("heading", { name: "จัดการรุ่น", exact: true })).toBeVisible();
    } finally {
      await deleteMockUser(pendingEmail);
      await deleteMockUser(`e2e-qa-system-overview-${token}@ubu.ac.th`);
    }
  });

  test("SYS-02: keeps a rejection dialog retryable after a network error and ignores duplicate submit", async ({ page, context }) => {
    test.setTimeout(90_000);
    const token = randomUUID();
    const pendingEmail = `e2e-qa-system-reject-retry-${token}@ubu.ac.th`;
    const adminEmail = `e2e-qa-system-reject-retry-admin-${token}@ubu.ac.th`;
    const pendingName = "E2E Reject Retry Pending User";
    let pendingUserId: string | null = null;
    let attempts = 0;
    let routeUrl = "";

    try {
      await connectE2eDb();
      const pending = await UserModel.create({
        googleId: `mock-${pendingEmail}`,
        email: pendingEmail,
        name: pendingName,
        emailVerified: true,
        status: "pending",
        isSuperAdmin: false,
        superAdminSource: null,
        isGroupAdmin: false,
        groupId: null,
        studentRecordId: null,
        isMockUser: true,
      });
      pendingUserId = String(pending._id);
      routeUrl = `**/api/admin/system/users/${pendingUserId}/reject`;

      await loginAs(context, {
        email: adminEmail,
        name: "E2E Reject Retry Admin",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });
      await page.goto("/admin/system/pending", { waitUntil: "commit" });
      await page.waitForLoadState("networkidle");

      const request = visibleRecord(page, pendingEmail);
      await request.getByRole("button", { name: "ปฏิเสธคำขอ…", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: `ปฏิเสธ ${pendingName}`, exact: true })).toBeVisible();
      await dialog.getByLabel("เหตุผล").fill("ทดสอบ retry เมื่อเครือข่ายขัดข้อง");
      const submit = dialog.getByRole("button", { name: "ยืนยันปฏิเสธ", exact: true });

      await page.route(routeUrl, async (route) => {
        attempts += 1;
        // Keep the failed request pending long enough to observe the in-flight
        // disabled state before the rejection is surfaced by the browser.
        await new Promise((resolve) => setTimeout(resolve, 750));
        await route.abort("failed");
      });
      await submit.click();
      const submitButton = dialog.locator('form button[type="submit"]');
      await expect(submitButton).toBeDisabled();
      await dialog.locator("form").evaluate((form) => (form as HTMLFormElement).requestSubmit());
      await expect.poll(() => attempts).toBe(1);
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่" }).last()).toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(submit).toBeEnabled();
      expect((await UserModel.findById(pendingUserId).lean())?.status).toBe("pending");

      await page.unroute(routeUrl);
      await submit.click();
      await expect(page).toHaveURL(/\/admin\/system\/pending\/?$/);
      await expect(visibleRecord(page, pendingEmail)).toHaveCount(0);
      const rejected = await UserModel.findById(pendingUserId).lean();
      expect(rejected?.status).toBe("rejected");
      expect(rejected?.rejectionReason).toBe("ทดสอบ retry เมื่อเครือข่ายขัดข้อง");
    } finally {
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });

  test("SYS-05: reports unknown CSV columns and malformed rows without partial import", async ({ page, context }) => {
    test.setTimeout(90_000);
    const adminEmail = `e2e-qa-system-csv-parser-${randomUUID()}@ubu.ac.th`;
    const validStudentId = randomTestStudentId("65");

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E CSV Parser Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/students", { waitUntil: "commit" });
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "นำเข้า CSV", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "นำเข้ารายชื่อนักศึกษาจาก CSV", exact: true })).toBeVisible();

      await dialog.locator("#csv-file").setInputFiles({
        name: "unknown-column.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("studentId,fullName,department\n65123456789,ชื่อทดสอบ,บัญชี\n", "utf8"),
      });
      const unknownColumnResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/students/import") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      expect((await unknownColumnResponse).status()).toBe(400);
      await expect(dialog.locator("tbody tr")).toHaveCount(1);
      await expect(dialog.locator("tbody tr").first()).toContainText("ไม่รู้จักคอลัมน์: department");

      await dialog.locator("#csv-file").setInputFiles({
        name: "malformed-row.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(`studentId,fullName\n${validStudentId},ชื่อที่ไม่ควรถูกบันทึก\nnot-a-student,แถวผิด\n`, "utf8"),
      });
      const malformedResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/students/import") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      expect((await malformedResponse).status()).toBe(400);
      await expect(dialog.locator("tbody tr")).toHaveCount(1);
      await expect(dialog.locator("tbody tr").first()).toContainText("3");
      await expect(dialog.locator("tbody tr").first()).toContainText('รหัสนักศึกษาไม่ถูกต้อง: "not-a-student"');
      await expect(dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true })).toBeEnabled();

      await connectE2eDb();
      expect(await StudentRecordModel.countDocuments({ studentId: validStudentId })).toBe(0);
    } finally {
      await connectE2eDb();
      await StudentRecordModel.deleteMany({ studentId: validStudentId });
      await deleteMockUser(adminEmail);
    }
  });

  test("SYS-06: blocks batch confirmation when a selected cohort has no eligible members", async ({ page, context }) => {
    test.setTimeout(90_000);
    const emptyCohort = await createRandomTestCohort();
    const memberCohort = await createRandomTestCohort();
    const memberEmail = `e2e-qa-system-batch-empty-member-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-qa-system-batch-empty-admin-${randomUUID()}@ubu.ac.th`;
    const title = `E2E batch empty cohort ${randomUUID()}`;
    const studentId = randomTestStudentId(memberCohort.cohortCode);
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: "E2E Batch Eligible Member",
      rosterEmail: memberEmail,
    });

    try {
      await createActiveLinkedMember({ email: memberEmail, name: "E2E Batch Eligible Member", studentRecordId });
      await loginAs(context, {
        email: adminEmail,
        name: "E2E Batch Empty Cohort Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/batches/new", { waitUntil: "commit" });
      await page.waitForLoadState("networkidle");
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("ตรวจสอบรุ่นที่ไม่มีสมาชิกเข้าเงื่อนไข");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("25");
      await setDateInput(page, "วันครบกำหนด", futureDateIso());
      await page.getByRole("checkbox", { name: new RegExp(`รุ่น ${emptyCohort.cohortCode}`) }).check();
      await page.getByRole("checkbox", { name: new RegExp(`รุ่น ${memberCohort.cohortCode}`) }).check();

      await page.getByRole("button", { name: "ตรวจสอบและไปขั้นยืนยัน", exact: true }).click();
      await expect(page.getByRole("heading", { name: "ตรวจสอบก่อนยืนยัน", exact: true })).toBeVisible();
      await expect(visibleRecord(page, new RegExp(`รุ่น ${emptyCohort.cohortCode}`))).toContainText("0 คน");
      await expect(visibleRecord(page, new RegExp(`รุ่น ${memberCohort.cohortCode}`))).toContainText("1 คน");
      await expect(page.getByText("ทุกรุ่นที่เลือกต้องมีสมาชิกที่เข้าเงื่อนไขอย่างน้อย 1 คน กรุณากลับไปเลือกรุ่นใหม่", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "ยืนยันสร้างรายการข้ามรุ่น", exact: true })).toBeDisabled();

      await connectE2eDb();
      expect(await CollectionBatchModel.countDocuments({ title })).toBe(0);
    } finally {
      await deleteBatchByTitle(title);
      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
      await deleteMockUser(adminEmail);
      await deleteOwnedCohorts([emptyCohort.groupId, memberCohort.groupId]);
    }
  });

  test("SYS-08: keeps all service switches dirty but blocks save until an invalid contact is fixed", async ({ page, context }, testInfo) => {
    test.skip(testInfo.config.workers !== 1, "singleton AppSettings fixture requires --workers=1");
    test.setTimeout(90_000);

    const adminEmail = `e2e-qa-system-settings-combination-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotSystemSettings();
    let adminUserId: string | null = null;

    try {
      adminUserId = await loginAs(context, {
        email: adminEmail,
        name: "E2E System Settings Combination Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/settings", { waitUntil: "commit" });
      await page.waitForLoadState("networkidle");

      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const saveButton = saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า", exact: true });
      const switchValues = [
        { name: "เปิดการส่งอีเมล", value: original.emailSendingEnabled },
        { name: "เปิดอ่านข้อความจากสลิป", value: original.ocrEnabled },
        { name: "สร้างรอบเก็บเงินอัตโนมัติ", value: original.automaticCyclesEnabled },
      ];

      for (const setting of switchValues) {
        const control = page.getByRole("switch", { name: setting.name });
        await expect(control).toHaveAttribute("aria-checked", String(setting.value));
        await control.click();
        await expect(control).toHaveAttribute("aria-checked", String(!setting.value));
      }

      const contactInput = page.locator("#system-support-contact");
      await contactInput.fill("javascript:alert(1)");
      await expect(contactInput).toHaveAttribute("aria-invalid", "true");
      await expect(saveButton).toBeDisabled();
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");

      const validContact = `https://example.com/kebngein/${randomUUID()}`;
      await contactInput.fill(validContact);
      await expect(contactInput).not.toHaveAttribute("aria-invalid", "true");
      await expect(saveButton).toBeEnabled();
      const saveResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/settings") && response.request().method() === "PATCH",
      );
      await saveButton.click();
      expect((await saveResponse).ok()).toBe(true);
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");

      await page.reload({ waitUntil: "networkidle" });
      for (const setting of switchValues) {
        await expect(page.getByRole("switch", { name: setting.name })).toHaveAttribute("aria-checked", String(!setting.value));
      }
      await expect(page.locator("#system-support-contact")).toHaveValue(validContact);

      const persisted = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
      expect(persisted?.emailSendingEnabled).toBe(!original.emailSendingEnabled);
      expect(persisted?.ocrEnabled).toBe(!original.ocrEnabled);
      expect(persisted?.automaticCyclesEnabled).toBe(!original.automaticCyclesEnabled);
      expect(persisted?.supportContact).toBe(validContact);
    } finally {
      try {
        await restoreSystemSettings(original);
      } finally {
        if (adminUserId) {
          await AuditLogModel.deleteMany({
            actorUserId: new Types.ObjectId(adminUserId),
            entityType: "AppSettings",
            entityId: APP_SETTINGS_ID,
          });
        }
        await deleteMockUser(adminEmail);
      }
    }
  });
});
