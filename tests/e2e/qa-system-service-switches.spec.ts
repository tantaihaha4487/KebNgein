import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { AuditLogModel, AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";
import { connectE2eDb } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

type ServiceSwitchSnapshot = {
  exists: boolean;
  ocrEnabled: boolean;
  automaticCyclesEnabled: boolean;
  updatedBy: string | null;
};

async function snapshotServiceSwitches(): Promise<ServiceSwitchSnapshot> {
  await connectE2eDb();
  const settings = await AppSettingsModel.findById(APP_SETTINGS_ID).lean();
  return {
    exists: Boolean(settings),
    ocrEnabled: settings?.ocrEnabled ?? true,
    automaticCyclesEnabled: settings?.automaticCyclesEnabled ?? true,
    updatedBy: settings?.updatedBy ? String(settings.updatedBy) : null,
  };
}

async function restoreServiceSwitches(snapshot: ServiceSwitchSnapshot): Promise<void> {
  await connectE2eDb();
  if (!snapshot.exists) {
    await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
    return;
  }
  await AppSettingsModel.updateOne(
    { _id: APP_SETTINGS_ID },
    {
      $set: {
        ocrEnabled: snapshot.ocrEnabled,
        automaticCyclesEnabled: snapshot.automaticCyclesEnabled,
        updatedBy: snapshot.updatedBy,
      },
    },
    { upsert: true },
  );
}

test.describe("QA: super-admin service switches", () => {
  // AppSettings is a system-wide singleton. Keep this file's writes ordered, and
  // run them once on desktop so the desktop/mobile projects cannot race each other.
  test.describe.configure({ mode: "serial" });

  test("super admin can toggle OCR and automatic cycles together and persist both", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings write — run once");

    const email = `e2e-qa-system-service-switches-${randomUUID()}@ubu.ac.th`;
    const original = await snapshotServiceSwitches();
    let adminUserId: string | undefined;
    try {
      adminUserId = await loginAs(context, { email, name: "E2E QA System Service Switches", isSuperAdmin: true, status: "active" });
      await page.goto("/admin/system/settings");

      const saveRegion = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const ocrSwitch = page.getByRole("switch", { name: "เปิดอ่านข้อความจากสลิป" });
      const automaticCyclesSwitch = page.getByRole("switch", { name: "สร้างรอบเก็บเงินอัตโนมัติ" });
      let patchRequests = 0;
      page.on("request", (request) => {
        if (request.url().endsWith("/api/admin/system/settings") && request.method() === "PATCH") patchRequests += 1;
      });

      await expect(ocrSwitch).toHaveAttribute("aria-checked", String(original.ocrEnabled));
      await expect(automaticCyclesSwitch).toHaveAttribute("aria-checked", String(original.automaticCyclesEnabled));

      await ocrSwitch.click();
      await automaticCyclesSwitch.click();
      await expect(ocrSwitch).toHaveAttribute("aria-checked", String(!original.ocrEnabled));
      await expect(automaticCyclesSwitch).toHaveAttribute("aria-checked", String(!original.automaticCyclesEnabled));
      await expect(saveRegion.getByRole("status")).toHaveText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก");

      const saveResponse = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/settings") && response.request().method() === "PATCH",
      );
      await saveRegion.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      expect((await saveResponse).ok()).toBe(true);
      await expect(saveRegion.getByRole("status")).toHaveText("บันทึกการตั้งค่าระบบแล้ว");
      expect(patchRequests).toBe(1);

      await page.reload();
      await expect(page.getByRole("switch", { name: "เปิดอ่านข้อความจากสลิป" })).toHaveAttribute("aria-checked", String(!original.ocrEnabled));
      await expect(page.getByRole("switch", { name: "สร้างรอบเก็บเงินอัตโนมัติ" })).toHaveAttribute("aria-checked", String(!original.automaticCyclesEnabled));

      const persisted = await AppSettingsModel.findById(APP_SETTINGS_ID, { ocrEnabled: 1, automaticCyclesEnabled: 1 }).lean();
      expect(persisted?.ocrEnabled).toBe(!original.ocrEnabled);
      expect(persisted?.automaticCyclesEnabled).toBe(!original.automaticCyclesEnabled);
    } finally {
      try {
        await restoreServiceSwitches(original);
      } finally {
        if (adminUserId) {
          await AuditLogModel.deleteMany({
            actorUserId: adminUserId,
            entityType: "AppSettings",
            entityId: APP_SETTINGS_ID,
          });
        }
        await deleteMockUser(email);
      }
    }
  });
});
