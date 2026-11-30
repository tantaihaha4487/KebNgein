import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import sharp from "sharp";
import { StudentRecordModel } from "@/lib/db/models";
import { ProblemReportModel } from "@/lib/db/models/problem-report.model";
import { problemReportMessages as m } from "@/i18n/messages/th/common/problem-reports";
import { problemReportScreenshotMessages as a } from "@/i18n/messages/th/common/problem-report-screenshots";
import { adminReportsPath, memberReportsPath } from "@/lib/problem-reports/contract";
import { REPORT_SCREENSHOT_MAX_BYTES, reportScreenshotPath } from "@/lib/problem-reports/screenshot-contract";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

async function fixtureMember(context: BrowserContext, cohort: Awaited<ReturnType<typeof createRandomTestCohort>>, isGroupAdmin = false) {
  await connectE2eDb();
  const student = await StudentRecordModel.create({
    groupId: cohort.groupId,
    studentId: randomTestStudentId(cohort.cohortCode),
    fullName: "สมาชิกตัวอย่าง",
  });
  return loginAs(context, {
    ...cohort,
    email: `e2e-screenshot-${randomUUID()}@ubu.ac.th`,
    studentRecordId: String(student._id),
    isGroupAdmin,
  });
}

async function makeScreenshot() {
  return sharp({ create: { width: 64, height: 40, channels: 3, background: "#2984b5" } }).png().toBuffer();
}

test("member previews and submits a private screenshot; only owner and super admin can view it", async ({ page, context, browser, baseURL }) => {
  const cohort = await createRandomTestCohort();
  const stranger = await browser.newContext({ baseURL });
  const groupAdmin = await browser.newContext({ baseURL });
  const superAdmin = await browser.newContext({ baseURL });
  const signedOut = await browser.newContext({ baseURL });
  const contexts = [stranger, groupAdmin, superAdmin, signedOut];
  const ownerId = await fixtureMember(context, cohort);
  try {
    await fixtureMember(stranger, cohort);
    await fixtureMember(groupAdmin, cohort, true);
    await loginAs(superAdmin, { email: `e2e-screenshot-admin-${randomUUID()}@ubu.ac.th`, isSuperAdmin: true });

    await page.goto(`${memberReportsPath}/new`);
    await expect(page.getByText(a.privacy)).toBeVisible();
    const file = page.getByLabel(a.field);
    await file.setInputFiles({ name: "screen.txt", mimeType: "text/plain", buffer: Buffer.from("text") });
    await expect(page.getByText(a.invalid)).toBeVisible();
    await expect(page.getByRole("button", { name: m.submit, exact: true })).toBeDisabled();
    await file.setInputFiles({ name: "large.png", mimeType: "image/png", buffer: Buffer.alloc(REPORT_SCREENSHOT_MAX_BYTES + 1) });
    await expect(page.getByText(a.tooLarge)).toBeVisible();

    const png = await makeScreenshot();
    await file.setInputFiles({ name: "screen.png", mimeType: "image/png", buffer: png });
    await expect(page.getByRole("img", { name: a.preview })).toBeVisible();
    await page.getByRole("button", { name: a.remove }).click();
    await expect(page.getByRole("img", { name: a.preview })).toHaveCount(0);
    await expect(file).toHaveValue("");

    await file.setInputFiles({ name: "screen.png", mimeType: "image/png", buffer: png });
    await page.getByLabel(m.details).fill("เห็นหน้าจอแสดงข้อผิดพลาด");
    await page.getByRole("button", { name: m.submit, exact: true }).click();
    await expect(page).toHaveURL(/\/support\/[0-9a-f]{24}$/);
    const id = new URL(page.url()).pathname.split("/").at(-1)!;
    const url = reportScreenshotPath(id);
    const image = page.getByRole("img", { name: a.attachment });
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(64);
    await expect(page.getByRole("link", { name: a.open })).toHaveAttribute("href", url);

    for (const allowed of [context, superAdmin]) {
      const response = await allowed.request.get(url);
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toContain("image/webp");
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(response.headers()["content-security-policy"]).toContain("sandbox");
      expect(response.headers()["x-content-type-options"]).toBe("nosniff");
      expect((await sharp(await response.body()).metadata()).format).toBe("webp");
    }
    for (const denied of [stranger, groupAdmin]) {
      expect((await denied.request.get(url)).status()).toBe(404);
    }
    const unauthenticated = await signedOut.request.get(url, { maxRedirects: 0 });
    expect([302, 307, 401]).toContain(unauthenticated.status());
    expect(unauthenticated.headers()["content-type"] ?? "").not.toContain("image/");

    const adminPage = await superAdmin.newPage();
    await adminPage.goto(`${adminReportsPath}/${id}`);
    await expect(adminPage.getByRole("img", { name: a.attachment })).toBeVisible();

    // A report without a screenshot still submits through the existing entry point.
    await page.goto(`${memberReportsPath}/new`);
    await page.getByLabel(m.details).fill("ส่งโดยไม่แนบภาพ");
    await page.getByRole("button", { name: m.submit, exact: true }).click();
    await expect(page).toHaveURL(/\/support\/[0-9a-f]{24}$/);
    await expect(page.getByRole("img", { name: a.attachment })).toHaveCount(0);
    const plainId = new URL(page.url()).pathname.split("/").at(-1)!;
    expect((await context.request.get(reportScreenshotPath(plainId))).status()).toBe(404);
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
    await ProblemReportModel.deleteMany({ userId: ownerId });
  }
});
