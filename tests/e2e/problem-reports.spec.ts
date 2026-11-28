import { randomUUID } from "node:crypto";
import path from "node:path";
import { expect, test, type BrowserContext } from "@playwright/test";
import { AuditLogModel, CollectionModel, PaymentModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { adminReportsPath, memberReportsPath, REPORT_REPLY_LIMIT, reportReference } from "@/lib/problem-reports/contract";
import { notFoundMessages } from "@/i18n/messages/th/common/app";
import { problemReportMessages as m } from "@/i18n/messages/th/common/problem-reports";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();
const memberApi = "/api/member/problem-reports";
const adminApi = "/api/admin/system/problem-reports";

async function fixtureMember(context: BrowserContext, cohort: Awaited<ReturnType<typeof createRandomTestCohort>>, label: string) {
  await connectE2eDb();
  const student = await StudentRecordModel.create({
    groupId: cohort.groupId,
    studentId: randomTestStudentId(cohort.cohortCode),
    fullName: label,
  });
  const userId = await loginAs(context, {
    email: `e2e-support-${randomUUID()}@ubu.ac.th`,
    name: label,
    groupId: cohort.groupId,
    cohortCode: cohort.cohortCode,
    studentRecordId: String(student._id),
  });
  const collection = await CollectionModel.create({
    groupId: cohort.groupId,
    type: "urgent",
    title: `รายการทดสอบ ${label}`,
    amountPerMemberSatang: 5000,
    dueDate: new Date("2030-01-15T00:00:00Z"),
    createdBy: userId,
  });
  const payment = await PaymentModel.create({
    groupId: cohort.groupId,
    userId,
    studentRecordId: student._id,
    collectionId: collection._id,
    originalAmountSatang: 5000,
    netAmountDueSatang: 5000,
  });
  return { userId, paymentId: String(payment._id), collectionTitle: collection.title };
}

test("member support shortcut, ownership, super-admin triage and live counts", async ({ page, context, browser, baseURL }, testInfo) => {
  const firstCohort = await createRandomTestCohort();
  const secondCohort = await createRandomTestCohort();
  const otherContext = await browser.newContext({ baseURL });
  const superContext = await browser.newContext({ baseURL });
  const groupContext = await browser.newContext({ baseURL });
  const contexts = [otherContext, superContext, groupContext];
  let firstId = "";
  let secondId = "";
  let adminId = "";
  try {
    const member = await fixtureMember(context, firstCohort, "สมาชิกตัวอย่าง");
    const other = await fixtureMember(otherContext, secondCohort, "สมาชิกต่างรุ่น");
    await loginAs(groupContext, {
      email: `e2e-support-group-${randomUUID()}@ubu.ac.th`,
      ...firstCohort,
      isGroupAdmin: true,
    });
    adminId = await loginAs(superContext, {
      email: `e2e-support-super-${randomUUID()}@ubu.ac.th`,
      name: "ซูเปอร์แอดมินตัวอย่าง",
      isSuperAdmin: true,
    });

    const adminPage = await superContext.newPage();
    await adminPage.goto("/admin");
    const countsCard = adminPage.locator('[data-slot="card"]').filter({ has: adminPage.getByRole("heading", { name: m.dashboardTitle }) });
    const before = await (await superContext.request.get(`${adminApi}/counts`)).json();

    await page.goto("/dashboard");
    await page.getByRole("button", { name: m.accountMenu }).click();
    await page.getByRole("menuitem", { name: m.memberMenu }).click();
    await expect(page.getByRole("heading", { name: m.memberMenu, exact: true })).toBeVisible();
    await page.getByRole("link", { name: m.newReport }).click();
    await expect(page.getByLabel(m.payment)).toHaveValue("");

    await page.goto(`/payments/${member.paymentId}`);
    await page.getByRole("link", { name: m.paymentShortcut }).click();
    await expect(page.getByLabel(m.category)).toHaveValue("payment");
    await expect(page.getByLabel(m.payment)).toHaveValue(member.paymentId);
    await expect(page.getByLabel(m.payment).locator("option")).toHaveCount(2);
    const reportText = "โอนเงินแล้ว แต่หน้าชำระเงินยังแสดงยอดค้าง";
    await page.getByLabel(m.details).fill(reportText);
    await page.getByRole("button", { name: m.submit, exact: true }).click();
    await expect(page).toHaveURL(/\/support\/[0-9a-f]{24}$/);
    firstId = new URL(page.url()).pathname.split("/").at(-1)!;
    await expect(page.getByText(reportReference(firstId))).toBeVisible();
    await expect(page.getByRole("link", { name: member.collectionTitle })).toBeVisible();

    const rejected = await context.request.post(memberApi, { data: { category: "payment", details: "test", paymentId: other.paymentId } });
    expect(rejected.status()).toBe(404);
    expect((await context.request.post(memberApi, { data: { category: "payment", details: "  " } })).status()).toBe(400);
    expect((await context.request.post(memberApi, { data: { category: "payment", details: "test", userId: other.userId } })).status()).toBe(400);
    const deniedPage = await otherContext.newPage();
    await deniedPage.goto(`${memberReportsPath}/${firstId}`);
    // Next can stream a not-found view after it has already sent HTTP 200.
    await expect(deniedPage.getByRole("heading", { name: notFoundMessages.notFound })).toBeVisible();
    await expect(deniedPage.getByText(reportText, { exact: true })).toHaveCount(0);

    const second = await otherContext.request.post(memberApi, { data: { category: "account", details: "ต้องการความช่วยเหลือเรื่องบัญชี" } });
    expect(second.status()).toBe(201);
    secondId = (await second.json()).id;
    await page.goto(memberReportsPath);
    await expect(page.getByRole("link", { name: new RegExp(reportReference(firstId)) })).toBeVisible();
    await expect(page.getByText(reportReference(secondId))).toHaveCount(0);

    const forbidden = await groupContext.request.patch(`${adminApi}/${firstId}`, { data: { status: "resolved", revision: 0 } });
    expect(forbidden.status()).toBe(403);
    expect((await groupContext.request.get(`${adminApi}/counts`)).status()).toBe(403);
    expect((await context.request.get(`${adminApi}/counts`)).status()).toBe(403);
    const groupPage = await groupContext.newPage();
    await groupPage.goto(adminReportsPath);
    await expect(groupPage).not.toHaveURL(new RegExp(adminReportsPath));
    await expect(groupPage.getByText(m.adminTitle, { exact: true })).toHaveCount(0);

    // Existing dashboard and menu receive counts from the same live source.
    await adminPage.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(countsCard.getByRole("link", { name: `${m.statuses.new} ${before.new + 2}` })).toBeVisible();
    if (testInfo.project.name === "desktop-chromium") {
      await expect(adminPage.getByRole("link", { name: new RegExp(`${m.adminTitle}.*${before.new + 2}`) })).toBeVisible();
      if (process.env.KEBNGEIN_REPORT_SCREENSHOTS) {
        await adminPage.screenshot({ path: path.join(process.env.KEBNGEIN_REPORT_SCREENSHOTS, "issue-5-dashboard-desktop.png"), animations: "disabled", style: "nextjs-portal { display: none !important }", fullPage: false });
      }
    }
    await countsCard.getByRole("link", { name: `${m.statuses.new} ${before.new + 2}` }).click();
    await expect(adminPage).toHaveURL(/status=new$/);
    const firstLink = adminPage.getByRole("link", { name: new RegExp(reportReference(firstId)) });
    const secondLink = adminPage.getByRole("link", { name: new RegExp(reportReference(secondId)) });
    await expect(firstLink).toBeVisible();
    await expect(secondLink).toBeVisible();
    expect(await secondLink.evaluate((e, firstReference) =>
      Boolean(e.parentElement?.nextElementSibling?.textContent?.includes(firstReference)), reportReference(firstId))).toBe(true);

    await firstLink.click();
    await expect(adminPage.getByRole("link", { name: member.collectionTitle })).toHaveAttribute("href", `/admin/${firstCohort.cohortCode}/payments/${member.paymentId}`);
    await adminPage.getByLabel(m.status, { exact: true }).selectOption("acknowledged");
    const reply = "รับเรื่องแล้ว กำลังตรวจสอบยอดให้ค่ะ";
    await adminPage.getByLabel(m.reply).fill(reply);
    await adminPage.getByRole("button", { name: m.save }).click();
    await expect(adminPage.getByText(reply, { exact: true })).toBeVisible();
    const stale = await superContext.request.patch(`${adminApi}/${firstId}`, { data: { status: "resolved", revision: 0 } });
    expect(stale.status()).toBe(409);

    await page.goto(`${memberReportsPath}/${firstId}`);
    await expect(page.getByText(m.statuses.acknowledged, { exact: true })).toBeVisible();
    await expect(page.getByText(reply, { exact: true })).toBeVisible();
    if (testInfo.project.name === "mobile-chromium" && process.env.KEBNGEIN_REPORT_SCREENSHOTS) {
      await page.screenshot({ path: path.join(process.env.KEBNGEIN_REPORT_SCREENSHOTS, "issue-5-member-mobile.png"), animations: "disabled", style: "nextjs-portal { display: none !important }", fullPage: true });
    }

    await adminPage.getByLabel(m.status, { exact: true }).selectOption("resolved");
    await adminPage.getByRole("button", { name: m.save }).click();
    await expect(adminPage.locator('[data-slot="badge"]').filter({ hasText: m.statuses.resolved })).toBeVisible();
    await adminPage.goto(`${adminReportsPath}?status=resolved`);
    await expect(adminPage.getByRole("link", { name: new RegExp(reportReference(firstId)) })).toBeVisible();
    await expect(adminPage.getByText(reportReference(secondId))).toHaveCount(0);
    expect(await (await superContext.request.get(`${adminApi}/counts`)).json()).toMatchObject({
      open: before.open + 1, new: before.new + 1, acknowledged: before.acknowledged,
    });
    const audit = await AuditLogModel.findOne({ actorUserId: adminId, entityId: firstId, action: "problem_report_updated" }).lean();
    expect(audit?.metadata).not.toHaveProperty("reply");
    await ProblemReportModel.updateOne({ _id: firstId }, {
      $set: { replies: Array.from({ length: REPORT_REPLY_LIMIT }, () => ({
        actorUserId: adminId, text: "Existing fixture reply", createdAt: new Date(),
      })) },
    });
    await adminPage.goto(`${adminReportsPath}/${firstId}`);
    await expect(adminPage.getByLabel(m.reply)).toBeDisabled();
    await expect(adminPage.getByText(m.replyLimit, { exact: true }).filter({ visible: true })).toBeVisible();
    const full = await superContext.request.patch(`${adminApi}/${firstId}`, {
      data: { status: "in_progress", revision: 2, reply: "Over limit" },
    });
    expect(full.status()).toBe(422);
    expect((await full.json()).error).toBe(m.replyLimit);
    await adminPage.getByLabel(m.status, { exact: true }).selectOption("in_progress");
    await adminPage.getByRole("button", { name: m.save }).click();
    await expect(adminPage.locator('[data-slot="badge"]').filter({ hasText: m.statuses.in_progress })).toBeVisible();

  } finally {
    const ids = [firstId, secondId].filter(Boolean);
    await Promise.allSettled(contexts.map((ctx) => ctx.close()));
    if (ids.length) await ProblemReportModel.deleteMany({ _id: { $in: ids } });
    if (adminId) {
      await AuditLogModel.deleteMany({ actorUserId: adminId, action: "problem_report_updated" });
      await UserModel.deleteOne({ _id: adminId, isMockUser: true });
    }
    const groups = { $in: [firstCohort.groupId, secondCohort.groupId] };
    await Promise.all([
      UserModel.deleteMany({ groupId: groups, isMockUser: true }),
      StudentRecordModel.deleteMany({ groupId: groups }),
      PaymentModel.deleteMany({ groupId: groups }),
      CollectionModel.deleteMany({ groupId: groups }),
    ]);
  }
});
