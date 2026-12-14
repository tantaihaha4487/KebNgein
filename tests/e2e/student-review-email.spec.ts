import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { AppSettingsModel, APP_SETTINGS_ID, AuditLogModel, NotificationJobModel, UserModel } from "@/lib/db/models";
import { loginAs } from "./helpers/login";
import { ensureTestCohortForStudentId, randomTestStudentId } from "./helpers/db";
import { visibleRecord } from "./helpers/ui";
import { deleteMockUser } from "./helpers/billing";
import { deleteStudentRecord } from "./helpers/student-record";

test("student review email switches, rejection, resubmission and approval", async ({ page, browser }, testInfo) => {
  test.skip(testInfo.config.workers !== 1, "singleton AppSettings fixture requires --workers=1");
  test.setTimeout(180_000);
  const emails: string[] = [];
  const admin = `admin-${randomUUID()}@ubu.ac.th`;
  const adminId = await loginAs(page.context(), { email: admin, isSuperAdmin: true });
  const api = "/api/admin/system/settings";
  const original = await (await page.request.get(api)).json();
  const review = page.getByRole("switch", { name: "แจ้งผลการตรวจรหัสนักศึกษาทางอีเมล" });
  const master = page.getByRole("switch", { name: "เปิดการส่งอีเมล" });
  const description = page.getByText(/ส่งผลอนุมัติหรือเหตุผลที่ไม่ผ่าน/);
  const warning = page.getByText(/อีเมลแจ้งผลยังไม่ถูกส่ง/);
  const history = page.getByText("อีเมลแจ้งผลการตรวจรหัสนักศึกษาล่าสุด");
  try {
    expect((await page.request.patch(api, { data: { studentReviewEmailsEnabled: "true" } })).status()).toBe(400);
    expect((await page.request.patch(api, { data: { studentReviewEmailsEnabled: false, emailSendingEnabled: false } })).ok()).toBe(true);
    await page.goto("/admin/system/settings");
    await expect(review).not.toBeChecked();
    await expect(description).toHaveCount(0);
    await expect(warning).toHaveCount(0);
    await review.click();
    await expect(warning).toBeVisible();
    await expect(description).toHaveCount(0);
    await master.click();
    await expect(warning).toHaveCount(0);
    await expect(description).toBeVisible();

    for (const enabled of [true, false]) {
      if (!enabled) {
        await review.click();
        await expect(history).toHaveCount(0);
      }
      const region = page.getByRole("region", { name: "การบันทึกการตั้งค่าระบบ" });
      const saved = page.waitForResponse(r => r.url().endsWith(api) && r.request().method() === "PATCH");
      await region.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
      expect((await saved).status()).toBe(200);
      await page.reload();
      await expect(review).toBeChecked({ checked: enabled });
      await expect(description).toHaveCount(enabled ? 1 : 0);
      if (!enabled) await expect(history).toHaveCount(0);
      expect(await AuditLogModel.exists({ actorUserId: adminId, "metadata.changedFields": "studentReviewEmailsEnabled" })).toBeTruthy();

      const context = await browser.newContext();
      const email = `member-${randomUUID()}@ubu.ac.th`;
      emails.push(email);
      const studentId = randomTestStudentId();
      const reason = "กรุณาตรวจเลขสองหลักแรก";
      try {
        await ensureTestCohortForStudentId(studentId);
        const id = await loginAs(context, { email, status: "pending" });
        await UserModel.updateOne({ _id: id }, { groupId: null, pdpaConsentAt: new Date() });
        const member = await context.newPage();
        await member.goto("/onboarding/pending");
        await page.goto("/admin/system/pending?tab=pending");
        const row = visibleRecord(page, email);
        const dialog = page.getByRole("dialog");
        await row.getByRole("button", { name: "ปฏิเสธคำขอ…" }).click();
        await dialog.getByLabel("เหตุผล").fill(reason);
        await dialog.getByRole("button", { name: "ยืนยันปฏิเสธ" }).click();
        await expect(page).toHaveURL(/\/admin\/system\/pending$/);
        const jobs = { recipientUserId: id, type: "student_review", groupId: null } as const;
        expect(await NotificationJobModel.countDocuments(jobs)).toBe(enabled ? 1 : 0);
        if (enabled) await member.goto("/onboarding/rejected");
        else await member.getByRole("button", { name: "ตรวจสอบสถานะอีกครั้ง" }).click();
        await expect(member.getByText(reason, { exact: false })).toBeVisible();
        await member.getByLabel("รหัสนักศึกษา").fill(studentId);
        await member.getByRole("button", { name: "ส่งอีกครั้ง" }).click();
        await expect(member).toHaveURL(/\/onboarding\/pending$/);
        expect((await UserModel.findById(id))?.studentReviewId).toBeNull();
        await page.goto("/admin/system/pending?tab=pending");
        await row.getByRole("button", { name: "อนุมัติ", exact: true }).click();
        await dialog.getByLabel("รหัสนักศึกษา").fill(studentId);
        await dialog.getByRole("button", { name: "ยืนยันอนุมัติ" }).click();
        await expect(page).toHaveURL(/\/admin\/system\/pending$/);
        expect(await NotificationJobModel.countDocuments(jobs)).toBe(enabled ? 2 : 0);
        if (enabled) await member.goto("/");
        else await member.getByRole("button", { name: "ตรวจสอบสถานะอีกครั้ง" }).click();
        await expect(member).toHaveURL(/\/dashboard$/);
        expect((await member.request.patch(api, { data: { studentReviewEmailsEnabled: true } })).status()).toBe(403);
        await page.goto("/admin/system/settings");
        await expect(history).toHaveCount(enabled ? 1 : 0);
        if (enabled) {
          await master.click();
          await expect(history).toHaveCount(0);
          await expect(warning).toBeVisible();
          await master.click();
          await expect(history).toBeVisible();

          const raceEmail = `race-${randomUUID()}@ubu.ac.th`;
          emails.push(raceEmail);
          const raceId = await loginAs(context, { email: raceEmail, status: "pending" });
          const raceStudentId = randomTestStudentId();
          try {
            await ensureTestCohortForStudentId(raceStudentId);
            const endpoint = `/api/admin/system/users/${raceId}`;
            const responses = await Promise.all([
              page.request.post(`${endpoint}/approve`, { form: { studentId: raceStudentId }, maxRedirects: 0 }),
              page.request.post(`${endpoint}/reject`, { form: { reason }, maxRedirects: 0 }),
            ]);
            expect(responses.filter(r => r.headers().location?.endsWith("/pending"))).toHaveLength(1);
            const winner = await UserModel.findById(raceId);
            const queued = await NotificationJobModel.find({ recipientUserId: raceId, type: "student_review" });
            expect(queued).toHaveLength(1);
            expect(queued[0].templateData.status).toBe(winner?.status);
          } finally {
            await deleteStudentRecord(raceStudentId);
            await deleteMockUser(raceEmail);
          }
        }
      } finally {
        await context.close();
        await deleteStudentRecord(studentId);
        await deleteMockUser(email);
      }
    }
    await review.click();
    await expect(description).toBeVisible();
  } finally {
    await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, {
      emailSendingEnabled: original.emailSendingEnabled,
      studentReviewEmailsEnabled: original.studentReviewEmailsEnabled,
    });
    await NotificationJobModel.deleteMany({ type: "student_review", recipientEmail: { $in: emails } });
    await deleteMockUser(admin);
  }
});
