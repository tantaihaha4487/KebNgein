import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { StudentRecordModel } from "@/lib/db/models";
import { CSV_IMPORT_MAX_BYTES } from "@/lib/validation/csv-import";
import { connectE2eDb, randomTestStudentId } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";
import { clickUntilVisible } from "./helpers/ui";

test.describe("QA: final system CSV edge boundaries", () => {
  test("SYS-05: reports an empty CSV file with row feedback and imports no record", async ({ page, context }) => {
    const adminEmail = `e2e-qa-csv-empty-${randomUUID()}@ubu.ac.th`;
    const sentinelStudentId = randomTestStudentId("98");

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E CSV Empty File Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/students", { waitUntil: "commit" });
      const dialog = page.getByRole("dialog");
      await clickUntilVisible(page.getByRole("button", { name: "นำเข้า CSV", exact: true }), dialog);
      await expect(dialog.getByRole("heading", { name: "นำเข้ารายชื่อนักศึกษาจาก CSV", exact: true })).toBeVisible();
      await dialog.locator("#csv-file").setInputFiles({
        name: "empty.csv",
        mimeType: "text/csv",
        buffer: Buffer.alloc(0),
      });

      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/students/import") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      expect((await responsePromise).status()).toBe(400);
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("tbody tr")).toHaveCount(1);
      await expect(dialog.locator("tbody tr").first()).toContainText("ไฟล์ CSV ว่างเปล่า");

      await connectE2eDb();
      expect(await StudentRecordModel.countDocuments({ studentId: sentinelStudentId })).toBe(0);
    } finally {
      await connectE2eDb();
      await StudentRecordModel.deleteMany({ studentId: sentinelStudentId });
      await deleteMockUser(adminEmail);
    }
  });

  test("SYS-05: rejects a CSV over 2 MiB with size feedback and imports no record", async ({ page, context }) => {
    const adminEmail = `e2e-qa-csv-oversized-${randomUUID()}@ubu.ac.th`;
    const sentinelStudentId = randomTestStudentId("98");

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E CSV Oversized File Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/students", { waitUntil: "commit" });
      const dialog = page.getByRole("dialog");
      await clickUntilVisible(page.getByRole("button", { name: "นำเข้า CSV", exact: true }), dialog);
      await expect(dialog.getByRole("heading", { name: "นำเข้ารายชื่อนักศึกษาจาก CSV", exact: true })).toBeVisible();
      await dialog.locator("#csv-file").setInputFiles({
        name: "oversized.csv",
        mimeType: "text/csv",
        buffer: Buffer.alloc(CSV_IMPORT_MAX_BYTES + 1, "x"),
      });

      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/students/import") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      expect((await responsePromise).status()).toBe(413);
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("tbody tr")).toHaveCount(1);
      await expect(dialog.locator("tbody tr").first()).toContainText("ไฟล์ CSV ต้องมีขนาดไม่เกิน 2 MB");

      await connectE2eDb();
      expect(await StudentRecordModel.countDocuments({ studentId: sentinelStudentId })).toBe(0);
    } finally {
      await connectE2eDb();
      await StudentRecordModel.deleteMany({ studentId: sentinelStudentId });
      await deleteMockUser(adminEmail);
    }
  });
});
