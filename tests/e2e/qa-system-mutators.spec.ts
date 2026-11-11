import { randomInt, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AuditLogModel, AppSettingsModel, APP_SETTINGS_ID, CohortGroupModel, type AppSettingsDoc } from "@/lib/db/models";
import { connectE2eDb } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";
import { visibleRecord } from "./helpers/ui";

async function findUnusedCohortCode(): Promise<string> {
  await connectE2eDb();
  const candidates = Array.from({ length: 100 }, (_, index) => String(index).padStart(2, "0"));
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(0, index + 1);
    [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
  }
  const existing = new Set(await CohortGroupModel.distinct("cohortCode", { cohortCode: { $in: candidates } }));
  const available = candidates.find((code) => !existing.has(code));
  if (!available) throw new Error("No disposable cohort code is available for the E2E lifecycle test");
  return available;
}

type AcademicSettingsSnapshot = {
  exists: boolean;
  currentAcademicYear: AppSettingsDoc["currentAcademicYear"];
  updatedBy: AppSettingsDoc["updatedBy"];
};

async function snapshotAcademicSettings(): Promise<AcademicSettingsSnapshot> {
  await connectE2eDb();
  const settings = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
  return {
    exists: Boolean(settings),
    currentAcademicYear: settings?.currentAcademicYear ?? 2569,
    updatedBy: settings?.updatedBy ?? null,
  };
}

async function restoreAcademicSettings(snapshot: AcademicSettingsSnapshot): Promise<void> {
  await connectE2eDb();
  if (!snapshot.exists) {
    await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
    return;
  }
  await AppSettingsModel.updateOne(
    { _id: APP_SETTINGS_ID },
    { $set: { currentAcademicYear: snapshot.currentAcademicYear, updatedBy: snapshot.updatedBy } },
    { upsert: true },
  );
}

test.describe("QA: super-admin system mutators", () => {
  test.describe.configure({ mode: "serial" });

  test("super admin can create, rename, archive, and unarchive a cohort through the UI", async ({ page, context }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop-chromium",
      "shared E2E DB can exhaust the two-digit cohort-code space before the mobile project runs",
    );
    test.setTimeout(120_000);
    const email = `e2e-qa-system-cohort-${randomUUID()}@ubu.ac.th`;
    const cohortCode = await findUnusedCohortCode();
    const initialNickname = `QA รุ่น ${randomUUID().slice(0, 8)}`;
    const renamedNickname = `QA เปลี่ยนชื่อ ${randomUUID().slice(0, 8)}`;

    try {
      await loginAs(context, {
        email,
        name: "E2E QA System Cohort Mutator",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });
      await page.goto("/admin/system/cohorts", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "จัดการรุ่น", exact: true })).toBeVisible();

      await page.getByRole("button", { name: "สร้างรุ่น", exact: true }).first().click();
      const createDialog = page.getByRole("dialog");
      await expect(createDialog.getByRole("heading", { name: "สร้างรุ่น", exact: true })).toBeVisible();
      const createButton = createDialog.getByRole("button", { name: "สร้างรุ่น", exact: true });
      await expect(createButton).toBeDisabled();
      await createDialog.getByLabel("รหัสรุ่น").fill(cohortCode.slice(0, 1));
      await expect(createButton).toBeDisabled();
      await createDialog.getByLabel("รหัสรุ่น").fill(cohortCode);
      await createDialog.getByLabel("ชื่อเล่น (ไม่บังคับ)").fill(initialNickname);
      await expect(createDialog.getByText(new RegExp(`รุ่น ${cohortCode}`))).toBeVisible();
      await expect(createButton).toBeEnabled();
      await createButton.click();

      await expect(createDialog).toBeHidden();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกข้อมูลรุ่นแล้ว" }).last()).toBeVisible();
      let row = visibleRecord(page, new RegExp(`รุ่น ${cohortCode}`));
      await expect(row).toBeVisible();
      await expect(row).toContainText(initialNickname);

      const created = await CohortGroupModel.findOne({ cohortCode }).lean();
      expect(created).toBeTruthy();
      expect(created?.status).toBe("active");
      expect(created?.nickname).toBe(initialNickname);

      await row.getByRole("button", { name: "เปลี่ยนชื่อ", exact: true }).click();
      const renameDialog = page.getByRole("dialog");
      await expect(renameDialog.getByRole("heading", { name: `เปลี่ยนชื่อรุ่น ${cohortCode}`, exact: true })).toBeVisible();
      await renameDialog.getByLabel("ชื่อเล่น").fill(renamedNickname);
      await renameDialog.getByRole("button", { name: "บันทึกชื่อรุ่น", exact: true }).click();
      await expect(renameDialog).toBeHidden();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกข้อมูลรุ่นแล้ว" }).last()).toBeVisible();
      row = visibleRecord(page, new RegExp(`รุ่น ${cohortCode}`));
      await expect(row).toContainText(renamedNickname);

      const renamed = await CohortGroupModel.findOne({ cohortCode }).lean();
      expect(renamed?.nickname).toBe(renamedNickname);
      expect(renamed?.status).toBe("active");

      await row.getByRole("button", { name: "ปิดใช้งาน", exact: true }).click();
      const archiveDialog = page.getByRole("alertdialog");
      await expect(archiveDialog.getByRole("heading", { name: `ปิดใช้งานรุ่น ${cohortCode}?`, exact: true })).toBeVisible();
      await expect(archiveDialog).toContainText("ไม่มีรอบเก็บเงินที่กำลังเปิดอยู่");
      await archiveDialog.getByRole("button", { name: "ปิดใช้งานรุ่น", exact: true }).click();
      await expect(archiveDialog).toBeHidden();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกข้อมูลรุ่นแล้ว" }).last()).toBeVisible();

      const archived = await CohortGroupModel.findOne({ cohortCode }).lean();
      expect(archived?.status).toBe("archived");
      expect(archived?.nickname).toBe(renamedNickname);

      const archivedSection = page.locator("details");
      await archivedSection.locator("summary").click();
      row = visibleRecord(archivedSection, new RegExp(`รุ่น ${cohortCode}`));
      await expect(row).toBeVisible();
      await expect(row).toContainText(renamedNickname);
      await row.getByRole("button", { name: "เปิดใช้งาน", exact: true }).click();
      const unarchiveDialog = page.getByRole("alertdialog");
      await expect(unarchiveDialog.getByRole("heading", { name: `เปิดใช้งานรุ่น ${cohortCode}?`, exact: true })).toBeVisible();
      await unarchiveDialog.getByRole("button", { name: "เปิดใช้งานรุ่น", exact: true }).click();
      await expect(unarchiveDialog).toBeHidden();
      await expect(page.locator("[data-sonner-toast]").filter({ hasText: "บันทึกข้อมูลรุ่นแล้ว" }).last()).toBeVisible();

      const unarchived = await CohortGroupModel.findOne({ cohortCode }).lean();
      expect(unarchived?.status).toBe("active");
      expect(unarchived?.nickname).toBe(renamedNickname);
      await expect(visibleRecord(page, new RegExp(`รุ่น ${cohortCode}`))).toContainText(renamedNickname);
    } finally {
      await connectE2eDb();
      const created = await CohortGroupModel.findOne({ cohortCode }).select("_id").lean();
      if (created) {
        await AuditLogModel.deleteMany({ groupId: created._id });
        await CohortGroupModel.deleteOne({ _id: created._id });
      }
      await deleteMockUser(email);
    }
  });

  test("super admin validates, previews, and saves an academic-year change", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings write — run once");
    test.setTimeout(120_000);
    const email = `e2e-qa-system-year-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotAcademicSettings();
    const targetYear = original.currentAcademicYear < 2700 ? original.currentAcademicYear + 1 : original.currentAcademicYear - 1;

    try {
      await loginAs(context, {
        email,
        name: "E2E QA Academic Year Mutator",
        isSuperAdmin: true,
        cohortCode: "65",
        status: "active",
      });
      await page.goto("/admin/system/settings", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "ปีการศึกษา", exact: true })).toBeVisible();
      await page.waitForLoadState("networkidle");

      const yearInput = page.getByLabel("ปีการศึกษาใหม่");
      const previewButton = page.getByRole("button", { name: "แสดงตัวอย่าง", exact: true });
      await expect(yearInput).toHaveValue(String(original.currentAcademicYear + 1));
      await expect(previewButton).toBeEnabled();

      await yearInput.fill("2499");
      await expect(yearInput).toHaveAttribute("aria-invalid", "true");
      await expect(previewButton).toBeDisabled();
      await yearInput.fill("2701");
      await expect(yearInput).toHaveAttribute("aria-invalid", "true");
      await expect(previewButton).toBeDisabled();
      await yearInput.fill(String(original.currentAcademicYear));
      await expect(yearInput).toHaveAttribute("aria-invalid", "false");
      await expect(previewButton).toBeDisabled();

      await yearInput.fill(String(targetYear));
      await expect(yearInput).toHaveAttribute("aria-invalid", "false");
      await expect(previewButton).toBeEnabled();
      await previewButton.click();
      await expect(page.getByText("ตรวจสอบการเปลี่ยนแปลง", { exact: true })).toBeVisible();
      const previewRow = page.locator("tbody tr").filter({ hasText: "รุ่น 65" });
      await expect(previewRow).toBeVisible();
      await expect(previewRow.locator("td").nth(1)).toContainText("รุ่น 65");

      await page.getByRole("button", { name: "ยืนยันปีการศึกษาใหม่", exact: true }).click();
      const confirmation = page.getByRole("alertdialog");
      await expect(confirmation.getByRole("heading", { name: `ยืนยันเปลี่ยนปีการศึกษาเป็น พ.ศ. ${targetYear}?`, exact: true })).toBeVisible();
      const confirmationInput = confirmation.getByLabel("พิมพ์ปีการศึกษาใหม่");
      const saveButton = confirmation.getByRole("button", { name: "บันทึกปีการศึกษา", exact: true });
      await expect(saveButton).toBeDisabled();
      await confirmationInput.fill(String(targetYear - 1));
      await expect(saveButton).toBeDisabled();
      await confirmationInput.fill(String(targetYear));
      await expect(saveButton).toBeEnabled();
      await saveButton.click();

      await expect(confirmation).toBeHidden();
      await expect(page.getByText(`ตั้งปีการศึกษาเป็น พ.ศ. ${targetYear} แล้ว`, { exact: true })).toBeVisible();
      await expect(page.getByText(`พ.ศ. ${targetYear}`, { exact: true })).toBeVisible();
      const persisted = await AppSettingsModel.findById(APP_SETTINGS_ID, { currentAcademicYear: 1 }).lean();
      expect(persisted?.currentAcademicYear).toBe(targetYear);

      await page.reload();
      await expect(page.getByText(`พ.ศ. ${targetYear}`, { exact: true })).toBeVisible();
    } finally {
      try {
        await restoreAcademicSettings(original);
      } finally {
        await deleteMockUser(email);
      }
    }
  });
});
