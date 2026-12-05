import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import { AuditLogModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { notFoundMessages } from "@/i18n/messages/th/common/app";
import { problemReportMessages as m } from "@/i18n/messages/th/common/problem-reports";
import { adminReportsPath, memberReportsPath } from "@/lib/problem-reports/contract";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();
const memberApi = "/api/member/problem-reports";

async function fixtureMember(context: BrowserContext, cohort: Awaited<ReturnType<typeof createRandomTestCohort>>) {
  const student = await StudentRecordModel.create({
    groupId: cohort.groupId,
    studentId: randomTestStudentId(cohort.cohortCode),
    fullName: "Test member",
  });
  return loginAs(context, {
    email: `e2e-report-reply-${randomUUID()}@ubu.ac.th`,
    ...cohort,
    studentRecordId: String(student._id),
  });
}

test("the owner and Super Admin share one chronological thread without changing the report status on member reply", async ({ browser, page, context, baseURL }) => {
  await connectE2eDb();
  const cohort = await createRandomTestCohort();
  const otherContext = await browser.newContext({ baseURL });
  const superContext = await browser.newContext({ baseURL });
  let reportId = "";
  let adminId = "";
  try {
    await fixtureMember(context, cohort);
    await fixtureMember(otherContext, cohort);
    adminId = await loginAs(superContext, {
      email: `e2e-report-reply-admin-${randomUUID()}@ubu.ac.th`,
      isSuperAdmin: true,
    });

    const created = await context.request.post(memberApi, { data: { category: "other", details: "หน้าเว็บแสดงข้อมูลไม่ครบ" } });
    expect(created.status()).toBe(201);
    reportId = (await created.json()).id;
    const memberPage = `${memberReportsPath}/${reportId}`;
    const memberReplies = `${memberApi}/${reportId}/replies`;
    const adminApi = `/api/admin/system/problem-reports/${reportId}`;
    const firstLine = "พบปัญหาที่หน้าไหนคะ";
    const secondLine = "พบปัญหาที่หน้าแรกครับ";
    const thirdLine = "ขอบคุณสำหรับข้อมูลค่ะ";

    const asked = await superContext.request.patch(adminApi, { data: { status: "acknowledged", revision: 0, reply: firstLine } });
    expect(asked.status()).toBe(200);
    await page.goto(memberPage);
    await expect(page.getByText(firstLine, { exact: true })).toBeVisible();
    await page.getByLabel(m.memberReplyLabel).fill(`  ${secondLine}  `);
    await page.getByRole("button", { name: m.memberReplySubmit }).click();
    await expect(page.getByText(m.memberReplySent, { exact: true })).toBeVisible();
    await expect(page.getByText(secondLine, { exact: true })).toBeVisible();
    await expect(page.getByText(m.statuses.acknowledged, { exact: true })).toBeVisible();

    const otherPage = await otherContext.newPage();
    await otherPage.goto(memberPage);
    await expect(otherPage.getByRole("heading", { name: notFoundMessages.notFound })).toBeVisible();
    await expect(otherPage.getByText(secondLine, { exact: true })).toHaveCount(0);
    const rejected = await otherContext.request.post(memberReplies, { data: { reply: "Another member" } });
    expect(rejected.status()).toBe(404);
    expect((await rejected.json()).error).toBe(m.notFound);

    const adminPage = await superContext.newPage();
    await adminPage.goto(`${adminReportsPath}/${reportId}`);
    await expect(adminPage.getByText(secondLine, { exact: true })).toBeVisible();
    await adminPage.getByLabel(m.status, { exact: true }).selectOption("resolved");
    await adminPage.getByLabel(m.reply).fill(thirdLine);
    await adminPage.getByRole("button", { name: m.save }).click();
    await expect(adminPage.getByText(thirdLine, { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText(m.memberReplyClosed, { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: m.memberReplySubmit })).toHaveCount(0);
    for (const viewer of [page, adminPage]) {
      const thread = viewer.getByRole("region", { name: m.replies }).getByRole("list");
      const messages = thread.getByRole("listitem");
      await expect(messages).toHaveCount(3);
      const threadBox = (await thread.boundingBox())!;
      for (const [index, [author, body]] of [
        [m.adminName, firstLine], [m.memberReplyAuthor, secondLine], [m.adminName, thirdLine],
      ].entries()) {
        const roleBadge = messages.nth(index).locator('[data-slot="badge"]');
        await expect(roleBadge).toBeVisible();
        await expect(roleBadge).toHaveText(author);
        await expect(roleBadge).toHaveAttribute("data-variant", author === m.memberReplyAuthor ? "secondary" : "primary-soft");
        await expect(messages.nth(index).getByText(body, { exact: true })).toBeVisible();
        await expect(messages.nth(index).locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);
        const bubble = (await messages.nth(index).boundingBox())!;
        const onRight = (author === m.memberReplyAuthor) === (viewer === page);
        expect(bubble.width).toBeLessThan(threadBox.width);
        const inset = onRight ? threadBox.x + threadBox.width - bubble.x - bubble.width : bubble.x - threadBox.x;
        expect(Math.abs(inset)).toBeLessThan(2);
        expect(await messages.nth(index).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
    }
    const closed = await context.request.post(memberReplies, { data: { reply: "Still closed" } });
    expect(closed.status()).toBe(409);
    expect((await closed.json()).error).toBe(m.memberReplyClosed);
    const report = await ProblemReportModel.findById(reportId).lean();
    expect(report).toMatchObject({ status: "resolved", revision: 3 });
    expect(report?.replies).toHaveLength(3);
  } finally {
    await Promise.allSettled([otherContext.close(), superContext.close()]);
    if (reportId) {
      await ProblemReportModel.deleteOne({ _id: reportId });
      await AuditLogModel.deleteMany({ entityId: reportId, action: "problem_report_updated" });
    }
    if (adminId) await UserModel.deleteOne({ _id: adminId, isMockUser: true });
    await UserModel.deleteMany({ groupId: cohort.groupId, isMockUser: true });
    await StudentRecordModel.deleteMany({ groupId: cohort.groupId });
  }
});
