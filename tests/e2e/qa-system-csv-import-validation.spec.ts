import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { StudentRecordModel } from "@/lib/db/models";
import { connectE2eDb, randomTestStudentId } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { loginAs } from "./helpers/login";

test.describe("QA: rendered CSV import validation", () => {
  test("duplicate rows keep the dialog open and import no partial records", async ({ page, context }) => {
    const adminEmail = `e2e-qa-csv-duplicates-${randomUUID()}@ubu.ac.th`;
    const studentId = randomTestStudentId("98");
    const csv = `studentId,fullName\n${studentId},E2E valid first row\n${studentId},E2E duplicate row`;

    try {
      await loginAs(context, {
        email: adminEmail,
        name: "E2E CSV Validation Admin",
        isSuperAdmin: true,
        status: "active",
      });
      await page.goto("/admin/system/students", { waitUntil: "commit" });
      await page.getByRole("button", { name: "นำเข้า CSV", exact: true }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("heading", { name: "นำเข้ารายชื่อนักศึกษาจาก CSV", exact: true })).toBeVisible();
      await dialog.locator("#csv-file").setInputFiles({
        name: "duplicate-rows.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(csv, "utf8"),
      });

      const responsePromise = page.waitForResponse((response) =>
        response.url().endsWith("/api/admin/system/students/import") && response.request().method() === "POST",
      );
      await dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true }).click();
      const response = await responsePromise;
      expect(response.status()).toBe(400);
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("tbody tr")).toHaveCount(1);
      await expect(dialog.locator("tbody tr").first()).toContainText("3");
      await expect(dialog.locator("tbody tr").first()).toContainText(`รหัสนักศึกษาซ้ำกับแถวที่ 2: ${studentId}`);

      await connectE2eDb();
      expect(await StudentRecordModel.countDocuments({ studentId })).toBe(0);
      await expect(dialog.getByRole("button", { name: "นำเข้าไฟล์", exact: true })).toBeEnabled();
    } finally {
      await connectE2eDb();
      await StudentRecordModel.deleteMany({ studentId });
      await deleteMockUser(adminEmail);
    }
  });
});
