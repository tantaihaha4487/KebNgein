import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { deleteMockUser } from "./helpers/billing";
import { connectE2eDb, ensureTestCohortForStudentId, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { StudentRecordModel } from "@/lib/db/models";
import { buildRegRosterRtf } from "../helpers/reg-roster-fixture";

registerTestCohortReservationCleanup();

const rosterFile = (students: Parameters<typeof buildRegRosterRtf>[0]) => ({
  name: "studentByProgram_RTF.doc",
  mimeType: "application/msword",
  buffer: Buffer.from(buildRegRosterRtf(students)),
});

test.describe("REG roster import", () => {
  test("super admin previews a REG file, then imports only new enrolled students", async ({ page, context }) => {
    const adminEmail = `e2e-reg-import-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email: adminEmail, name: "E2E REG Import Admin", isSuperAdmin: true, status: "active" });
    const existingId = randomTestStudentId();
    const cohortCode = existingId.slice(0, 2);
    const newId = randomTestStudentId(cohortCode);
    const leaveId = randomTestStudentId(cohortCode);
    const resignedId = randomTestStudentId(cohortCode);
    await createAvailableStudentRecord({ studentId: existingId, fullName: "ชื่อเดิม ในระบบ" });
    await ensureTestCohortForStudentId(newId);

    try {
      await page.goto("/admin/system/students");
      await page.getByRole("button", { name: "นำเข้าจาก REG" }).click();
      const dialog = page.getByRole("dialog", { name: "นำเข้ารายชื่อจาก REG" });
      await dialog.getByLabel("ไฟล์จาก REG").setInputFiles(
        rosterFile([
          { studentId: existingId, fullName: "นายมีอยู่ แล้ว" },
          { studentId: newId, fullName: "นางสาวคนใหม่ หนึ่ง" },
          { studentId: leaveId, fullName: "นายลาพัก การศึกษา", statusCode: "12" },
          { studentId: resignedId, fullName: "นายลา ออก", statusCode: "60" },
        ])
      );
      await dialog.getByRole("button", { name: "ดูตัวอย่าง" }).click();

      await expect(dialog.getByText(`รุ่น ${cohortCode}`)).toBeVisible();
      await expect(dialog.getByRole("cell", { name: newId })).toBeVisible();
      await expect(dialog.getByRole("cell", { name: leaveId })).toBeVisible();
      await expect(dialog.getByText("ข้าม 1 คนที่ไม่ได้เรียนแล้ว")).toBeVisible();
      await expect(dialog.getByText("ข้าม 1 คนที่มีในระบบแล้ว")).toBeVisible();

      await connectE2eDb();
      expect(await StudentRecordModel.countDocuments({ studentId: { $in: [newId, leaveId, resignedId] } })).toBe(0);

      await dialog.getByRole("button", { name: "นำเข้า 2 คน" }).click();
      await expect(page.getByText("นำเข้าแล้ว 2 คน")).toBeVisible();
      await expect(dialog).toBeHidden();

      const records = await StudentRecordModel.find({ studentId: { $in: [existingId, newId, leaveId, resignedId] } }).lean();
      expect(records.map((record) => record.studentId).sort()).toEqual([existingId, newId, leaveId].sort());
      expect(records.find((record) => record.studentId === existingId)?.fullName).toBe("ชื่อเดิม ในระบบ");
      expect(records.find((record) => record.studentId === newId)?.fullName).toBe("นางสาวคนใหม่ หนึ่ง");
    } finally {
      await Promise.all([existingId, newId, leaveId, resignedId].map((id) => deleteStudentRecord(id)));
      await deleteMockUser(adminEmail);
    }
  });

  test("a file that is not a REG roster shows an error and imports nothing", async ({ page, context }) => {
    const adminEmail = `e2e-reg-import-bad-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email: adminEmail, name: "E2E REG Import Admin", isSuperAdmin: true, status: "active" });
    try {
      await page.goto("/admin/system/students");
      await page.getByRole("button", { name: "นำเข้าจาก REG" }).click();
      const dialog = page.getByRole("dialog", { name: "นำเข้ารายชื่อจาก REG" });
      await dialog.getByLabel("ไฟล์จาก REG").setInputFiles({
        name: "real-word.doc",
        mimeType: "application/msword",
        buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]),
      });
      await dialog.getByRole("button", { name: "ดูตัวอย่าง" }).click();
      await expect(dialog.getByRole("alert")).toContainText("ไม่ใช่ไฟล์รายชื่อจาก REG");
      await expect(dialog.getByRole("button", { name: /^นำเข้า \d+ คน$/ })).toHaveCount(0);
    } finally {
      await deleteMockUser(adminEmail);
    }
  });

  test("a cohort admin cannot import a REG roster", async ({ page, context }) => {
    const email = `e2e-reg-import-group-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "E2E Group Admin", isGroupAdmin: true, status: "active" });
    const studentId = randomTestStudentId();
    await ensureTestCohortForStudentId(studentId);
    try {
      const response = await page.request.post("/api/admin/system/students/import-reg", {
        multipart: { intent: "import", file: rosterFile([{ studentId, fullName: "นายไม่ควร เข้า" }]) },
      });
      expect(response.status()).toBe(403);
      await connectE2eDb();
      expect(await StudentRecordModel.findOne({ studentId }).lean()).toBeNull();
    } finally {
      await deleteStudentRecord(studentId);
      await deleteMockUser(email);
    }
  });
});
