import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import mongoose from "mongoose";
import { loginAs } from "./helpers/login";
import { visibleRecord } from "./helpers/ui";
import { connectE2eDb, createRandomTestCohort, randomTestCohortCode, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { CohortGroupModel, CollectionModel, MemberBalanceLedgerModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { deleteSlipFile } from "@/lib/storage/gridfs";

registerTestCohortReservationCleanup();

const SLIP_FIXTURE = path.join(__dirname, "..", "..", "src", "app", "icon.png");

function randomStudentId(): string {
  return randomTestStudentId();
}

async function captureUiScreenshot(page: Page, filePath: string, fullPage = true): Promise<void> {
  await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
  const scrollY = await page.evaluate(async () => {
    await document.fonts.ready;
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return window.scrollY;
  });
  expect(scrollY).toBe(0);
  await page.screenshot({ path: filePath, fullPage, animations: "disabled" });
}

test.describe("payment workflow improvements", () => {
  test("member dashboard empty states remain clear and compact across responsive widths", async ({ page, context }, testInfo) => {
    test.setTimeout(90_000);
    const email = `e2e-empty-dashboard-${randomUUID()}@ubu.ac.th`;
    await loginAs(context, { email, name: "นักศึกษาทดสอบ", status: "active" });

    const screenshotDir = path.resolve(
      __dirname,
      "../../artifacts/ui-ux-loop/iteration-6",
      testInfo.project.name,
    );
    const captureScreenshots = testInfo.project.name === "desktop-chromium";
    if (captureScreenshots) fs.mkdirSync(screenshotDir, { recursive: true });

    try {
      for (const width of [390, 820, 1440]) {
        await page.setViewportSize({ width, height: width === 820 ? 1180 : width === 1440 ? 1000 : 844 });
        if (width === 390) await page.goto("/dashboard", { waitUntil: "commit" });
        await expect(page.getByRole("heading", { name: "ภาพรวม" })).toBeVisible({ timeout: 20_000 });
        await expect(page.getByRole("heading", { name: /เงินกองกลาง · รุ่น/ })).toBeVisible();
        const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(pageOverflow).toBeLessThanOrEqual(1);
        await expect(page.getByText("ประวัติการปรับเครดิต/หนี้", { exact: true })).toBeVisible();
        await expect(page.getByRole("heading", { name: "ประวัติการจ่ายเงิน", level: 2 })).toBeVisible();
        await expect(page.getByRole("heading", { name: "รายการที่ต้องทำ", level: 2 })).toBeVisible();
        await expect(page.getByText("ยังไม่มีรายการเก็บเงิน", { exact: true })).toHaveCount(1);
        await expect(page.getByText("ยังไม่มีรายการเก็บเงิน", { exact: true })).toBeVisible();
        const balanceHistory = page.locator("details[data-balance-history]");
        await expect(balanceHistory).not.toHaveAttribute("open");
        await expect(balanceHistory.locator("summary")).toContainText("0 รายการ");
        await expect(page.getByText("ยังไม่มีรายการที่จ่ายแล้ว", { exact: true })).toBeVisible();
        const headingOrder = await page.getByRole("heading").allTextContents();
        expect(headingOrder.indexOf("ภาพรวม")).toBeLessThan(headingOrder.findIndex((heading) => heading.startsWith("เงินกองกลาง · รุ่น ")));
        expect(headingOrder.findIndex((heading) => heading.startsWith("เงินกองกลาง · รุ่น "))).toBeLessThan(headingOrder.indexOf("การเงินของฉัน"));
        expect(headingOrder.indexOf("การเงินของฉัน")).toBeLessThan(headingOrder.indexOf("รายการที่ต้องทำ"));
        await balanceHistory.locator("summary").click();
        await expect(balanceHistory.getByText("ยังไม่มีประวัติการปรับเครดิตหรือหนี้", { exact: true })).toBeVisible();
        await balanceHistory.locator("summary").click();
        await expect(balanceHistory).not.toHaveAttribute("open");
        await page.waitForTimeout(900);
        if (captureScreenshots) {
          await captureUiScreenshot(page, path.join(screenshotDir, `member-empty-dashboard-${width}.png`));
        }
      }
    } finally {
      await deleteMockUser(email);
    }
  });

  test("admin dashboard task cards remain available across responsive widths", async ({ page, context }, testInfo) => {
    test.setTimeout(90_000);
    const cohortCode = randomTestCohortCode();
    await loginAs(context, {
      email: `e2e-dashboard-widths-${randomUUID()}@ubu.ac.th`,
      name: "ผู้ดูแลระบบ",
      isGroupAdmin: true,
      cohortCode,
      status: "active",
    });

    const screenshotDir = path.resolve(
      __dirname,
      "../../artifacts/ui-ux-loop/iteration-6",
      testInfo.project.name,
    );
    const captureScreenshots = testInfo.project.name === "desktop-chromium";
    if (captureScreenshots) fs.mkdirSync(screenshotDir, { recursive: true });

    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: width === 820 ? 1180 : width === 1440 ? 1000 : 844 });
      if (width === 390) {
        await page.goto(`/admin/${cohortCode}`, { waitUntil: "commit" });
      }
      await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible({ timeout: 20_000 });
      if (width === 390) {
        const adminNav = page.getByRole("navigation", { name: "เมนูรุ่น" });
        const sectionMenu = adminNav.getByRole("button");
        await expect(sectionMenu).toBeVisible();
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const unfocusedAppearance = await sectionMenu.evaluate((element) => {
          const style = getComputedStyle(element);
          return { outline: style.outline, boxShadow: style.boxShadow, borderColor: style.borderColor };
        });
        for (let tab = 0; tab < 20; tab += 1) {
          if (await sectionMenu.evaluate((element) => document.activeElement === element)) break;
          await page.keyboard.press("Tab");
        }
        await expect(sectionMenu).toBeFocused();
        await expect.poll(() => sectionMenu.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
        const focusedAppearance = await sectionMenu.evaluate((element) => {
          const style = getComputedStyle(element);
          return { outline: style.outline, boxShadow: style.boxShadow, borderColor: style.borderColor };
        });
        expect(focusedAppearance).not.toEqual(unfocusedAppearance);
        await page.keyboard.press("Enter");
        const firstMenuItem = page.getByRole("menuitem").first();
        await expect(firstMenuItem).toContainText("ตรวจสอบสลิป");
        await expect(firstMenuItem).toHaveAttribute("href", `/admin/${cohortCode}/payments?status=pending_review`);
        for (const item of await page.getByRole("menuitem").all()) {
          expect(await item.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
        }
        await firstMenuItem.click();
        await expect(page).toHaveURL(new RegExp(`/admin/${cohortCode}/payments\\?status=pending_review$`));
        await expect(page.getByRole("heading", { name: "ตรวจสอบสลิป" })).toBeVisible({ timeout: 20_000 });
        await page.goto(`/admin/${cohortCode}`, { waitUntil: "commit" });
        await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible({ timeout: 20_000 });
      }
      const chartHeading = page.getByRole("heading", { name: "อัตราการชำระ" });
      const workHeading = page.getByRole("heading", { name: "งานที่ต้องทำ" });
      const chartToggle = page.getByRole("button", { name: /กราฟและตารางข้อมูล/ });
      if (width < 1024) {
        await expect(chartToggle).toBeVisible();
        await expect(chartToggle).toHaveAttribute("aria-expanded", "false");
        await expect(workHeading).toBeVisible();
        await expect(chartHeading).toBeHidden();
        await chartToggle.click();
        await expect(chartToggle).toHaveAttribute("aria-expanded", "true");
        await expect(chartHeading).toBeVisible();
        const expandedHeadingOrder = await page.getByRole("heading").allTextContents();
        expect(expandedHeadingOrder.indexOf("งานที่ต้องทำ")).toBeLessThan(expandedHeadingOrder.indexOf("อัตราการชำระ"));
        await expect(page.locator("caption").filter({ hasText: "อัตราการชำระ" })).toBeAttached();
        await page.getByRole("button", { name: "ซ่อนกราฟและตารางข้อมูล" }).click();
        await expect(chartHeading).toBeHidden();
      } else {
        await expect(chartToggle).toBeHidden();
        await expect(chartHeading).toBeVisible();
        const headingOrder = await page.getByRole("heading").allTextContents();
        expect(headingOrder.indexOf("งานที่ต้องทำ")).toBeLessThan(headingOrder.indexOf("อัตราการชำระ"));
      }
      if (width >= 1024) {
        const desktopSlipReviewLink = page.getByRole("link", { name: "ตรวจสอบสลิป", exact: true });
        await expect(desktopSlipReviewLink).toHaveCount(1);
        await expect(desktopSlipReviewLink).toBeVisible();
        await expect(desktopSlipReviewLink).toHaveAttribute("href", `/admin/${cohortCode}/payments?status=pending_review`);
      }
      await expect(page.getByRole("link", { name: /สลิปรอตรวจสอบ/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /แจ้งเตือนล้มเหลว/ })).toBeVisible();
      await expect(page.getByRole("link", { name: /ยอดคงเหลือไม่ตรงกับประวัติ/ })).toBeVisible();
      await expect(page.getByText("ไม่มีงานค้าง", { exact: true })).toBeVisible();
      await page.waitForTimeout(900);
      if (captureScreenshots) {
        await captureUiScreenshot(page, path.join(screenshotDir, `admin-dashboard-${width}.png`));
      }
      if (width === 390) {
        await expect(page.getByRole("navigation", { name: "เมนูรุ่น" }).getByRole("button")).toBeVisible();
      }
    }
  });

  test("member summary and admin review stay clear across responsive widths", async ({ page, context }, testInfo) => {
    test.setTimeout(180_000);
    const title = "ค่ากิจกรรมภาคเรียนที่ 1/2569";
    const longTitle = "ค่ากิจกรรมภาคเรียนที่ 2/2569 สำหรับนักศึกษาทุกชั้นปี";
    const memberName = "นักศึกษาทดสอบ";
    const isolatedCohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(isolatedCohort.cohortCode);
    const memberEmail = `e2e-bulk-member-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-bulk-admin-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
    await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
    await connectE2eDb();
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    const groupId = new mongoose.Types.ObjectId(String(member!.groupId));
    const originalPromptPayId = (await CohortGroupModel.findById(groupId, { "settings.promptPayId": 1 }).lean())?.settings.promptPayId ?? null;
    const originalPromptPayRecipientName = (await CohortGroupModel.findById(groupId, { "settings.promptPayRecipientName": 1 }).lean())?.settings.promptPayRecipientName ?? null;
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title,
      amountPerMemberSatang: 10000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [
        {
          userId: member!._id,
          studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
          studentId,
          name: memberName,
        },
      ],
    });
    const openCollection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: longTitle,
      amountPerMemberSatang: 8000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [
        {
          userId: member!._id,
          studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
          studentId,
          name: memberName,
        },
      ],
    });
    const openPayment = await PaymentModel.create({
      groupId,
      collectionId: openCollection._id,
      userId: member!._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 8000,
      netAmountDueSatang: 8000,
      status: "unpaid",
    });
    await UserModel.updateOne({ _id: member!._id }, { $set: { balanceSatang: -15000 } });
    const slip = await SlipSubmissionModel.create({
      groupId,
      paymentId: new mongoose.Types.ObjectId(),
      userId: member!._id,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: `bulk-${randomUUID()}`,
      mimeType: "image/png",
      fileSize: 10,
      submittedPaidAmountSatang: 10000,
      qrTransaction: { bankCode: "004", referenceId: new mongoose.Types.ObjectId().toString() },
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: member!._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 10000,
      netAmountDueSatang: 10000,
      status: "pending_review",
      activeSlipSubmissionId: slip._id,
    });
    await SlipSubmissionModel.updateOne({ _id: slip._id }, { $set: { paymentId: payment._id } });
    await MemberBalanceLedgerModel.insertMany(
      Array.from({ length: 5 }, (_, index) => ({
        groupId,
        userId: member!._id,
        studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
        sourceType: index % 2 === 0 ? "admin_adjustment" : "overpayment",
        amountDeltaSatang: (index + 1) * 100,
        balanceAfterSatang: -15000 + (index + 1) * 100,
        createdAt: new Date(Date.now() - index * 60_000),
      }))
    );

    try {
      await CohortGroupModel.updateOne(
        { _id: groupId },
        {
          $unset: {
            "settings.promptPayId": 1,
            "settings.bankName": 1,
            "settings.bankAccountNumber": 1,
            "settings.bankAccountName": 1,
          },
        }
      );
      const screenshotDir = path.resolve(
        __dirname,
        "../../artifacts/ui-ux-loop/iteration-4",
        testInfo.project.name,
      );
      const memberScreenshotDir = path.resolve(
        __dirname,
        "../../artifacts/c10/member",
        process.env.C10_SCREENSHOT_STAGE ?? "after",
      );
      const captureScreenshots = testInfo.project.name === "desktop-chromium";
      if (captureScreenshots) {
        fs.mkdirSync(screenshotDir, { recursive: true });
        fs.mkdirSync(memberScreenshotDir, { recursive: true });
      }

      await loginAs(context, { email: memberEmail, name: memberName, status: "active", groupId: String(groupId) });
      for (const { width, height } of [
        { width: 390, height: 844 },
        { width: 820, height: 1180 },
        { width: 1440, height: 900 },
        { width: 1440, height: 1000 },
      ]) {
        await page.setViewportSize({ width, height });
        await page.goto("/dashboard", { waitUntil: "commit" });
        await page.waitForTimeout(900);
        await expect(page.getByRole("heading", { name: "การเงินของฉัน" })).toBeVisible({ timeout: 20_000 });
        const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(pageOverflow).toBeLessThanOrEqual(1);
        await expect(page.getByText("จาก 1 รายการ", { exact: true })).toBeVisible();
        await expect(page.getByText("ยอดที่ต้องจ่ายจากรายการปัจจุบัน", { exact: true })).toBeVisible();
        await expect(page.getByText("หนี้ส่วนตัวที่จะนำไปรวมในรายการถัดไป", { exact: true })).toBeVisible();
        await expect(page.getByText("รอผลตรวจสอบ").locator("xpath=following-sibling::*[1]")).toContainText("ไม่ต้องจ่ายซ้ำ");
        await expect(page.getByRole("heading", { name: /เงินกองกลาง · รุ่น/ })).toBeVisible();
        const fundCta = page.getByRole("link", { name: "ดูรายการกองกลาง" });
        await expect(fundCta).toBeVisible();
        if (width === 390) {
          await fundCta.click();
          await expect(page).toHaveURL(/\/balance$/);
          await expect(page.getByRole("heading", { name: "เงินกองกลาง", level: 1 })).toBeVisible({ timeout: 20_000 });
          await expect(page.getByRole("heading", { name: "รายการกองกลาง", level: 2 })).toBeVisible();
          await page.goto("/dashboard", { waitUntil: "commit" });
          await expect(page.getByRole("heading", { name: "การเงินของฉัน" })).toBeVisible({ timeout: 20_000 });
        }
        await expect(page.getByText(/฿\s*80\.00/).first()).toBeVisible();
        const headingOrder = await page.getByRole("heading").allTextContents();
        const fundHeadingIndex = headingOrder.findIndex((heading) => heading.startsWith("เงินกองกลาง · รุ่น "));
        expect(fundHeadingIndex).toBeGreaterThan(headingOrder.indexOf("ภาพรวม"));
        expect(fundHeadingIndex).toBeLessThan(headingOrder.indexOf("การเงินของฉัน"));
        expect(headingOrder.indexOf("การเงินของฉัน")).toBeLessThan(headingOrder.indexOf("รายการที่ต้องทำ"));
        expect(headingOrder.indexOf("รายการที่ต้องทำ")).toBeLessThan(headingOrder.indexOf("รอผลตรวจสอบ"));
        expect(headingOrder.indexOf("รอผลตรวจสอบ")).toBeLessThan(headingOrder.indexOf("ประวัติการจ่ายเงิน"));
        if (width === 1440) {
          const fundCard = page.locator('main [aria-labelledby="member-fund-heading"]');
          const fundAmount = fundCard.locator(".font-money").first();
          const [amountBounds, ctaBounds] = await Promise.all([fundAmount.boundingBox(), fundCta.boundingBox()]);
          expect(amountBounds).not.toBeNull();
          expect(ctaBounds).not.toBeNull();
          expect(amountBounds!.y + amountBounds!.height).toBeLessThanOrEqual(height + 1);
          expect(ctaBounds!.y + ctaBounds!.height).toBeLessThanOrEqual(height + 1);
        }
        if (width === 390) {
          const paymentRowLayout = await page.locator('a[href^="/payments/"]').first().evaluate((link) => {
            const title = link.querySelector<HTMLElement>(".line-clamp-2");
            const right = link.children[1] as HTMLElement | undefined;
            const titleRect = title?.getBoundingClientRect();
            const rightRect = right?.getBoundingClientRect();
            return {
              display: getComputedStyle(link).display,
              columns: getComputedStyle(link).gridTemplateColumns,
              linkWidth: link.getBoundingClientRect().width,
              titleWidth: title?.clientWidth,
              titleScrollWidth: title?.scrollWidth,
              titleRight: titleRect?.right,
              rightLeft: rightRect?.left,
              lineClamp: title ? getComputedStyle(title).getPropertyValue("-webkit-line-clamp") : null,
            };
          });
          expect(paymentRowLayout.titleRight).toBeLessThanOrEqual(paymentRowLayout.rightLeft!);
          expect(paymentRowLayout.lineClamp).toBe("2");
        }
        if (captureScreenshots) {
          await captureUiScreenshot(page, path.join(memberScreenshotDir, `dashboard-${width}x${height}.png`), false);
        }
        if (width === 390) {
          const balanceHistoryDetails = page.locator("details").filter({ hasText: "5 รายการ" });
          await expect(balanceHistoryDetails).toHaveCount(1);
          await expect(balanceHistoryDetails).not.toHaveAttribute("open");
          await balanceHistoryDetails.locator("summary").click();
          await expect(balanceHistoryDetails).toHaveAttribute("open", "");
          await expect(balanceHistoryDetails).toContainText("4.00");
          await balanceHistoryDetails.locator("summary").click();
        }
      }
      await UserModel.updateOne({ _id: member!._id }, { $set: { balanceSatang: 15000 } });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/dashboard", { waitUntil: "commit" });
      await expect(page.locator("#main-content").getByText("เครดิตส่วนตัวสำหรับลดรายการถัดไป", { exact: true })).toBeVisible();
      await UserModel.updateOne({ _id: member!._id }, { $set: { balanceSatang: -15000 } });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/payments/${openPayment._id}`, { waitUntil: "commit" });
      await page.waitForTimeout(900);
      await expect(page.getByRole("heading", { name: openCollection.title })).toBeVisible();
      const paymentPageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(paymentPageOverflow).toBeLessThanOrEqual(1);
      await expect(page.getByRole("alert").getByText("ยังไม่ได้ตั้งค่าช่องทางรับเงิน กรุณาติดต่อแอดมิน")).toBeVisible();
      await expect(page.getByText(/ส่งสลิปแล้วรอแอดมินตรวจ เมื่ออนุมัติแล้ว/)).toBeVisible();

      const amountInput = page.getByLabel("ยอดที่จ่ายจริง (฿)");
      await amountInput.focus();
      const focusedFieldOffsets = await page.evaluate(() => {
        const header = document.querySelector("header");
        const field = document.activeElement;
        return {
          headerBottom: header?.getBoundingClientRect().bottom ?? -1,
          fieldTop: field?.getBoundingClientRect().top ?? -1,
          fieldBottom: field?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY,
          viewportBottom: window.innerHeight,
        };
      });
      expect(focusedFieldOffsets.fieldTop).toBeGreaterThanOrEqual(focusedFieldOffsets.headerBottom - 1);
      expect(focusedFieldOffsets.fieldBottom).toBeLessThanOrEqual(focusedFieldOffsets.viewportBottom);

      const skipToContent = page.getByRole("link", { name: "ไปยังเนื้อหา" });
      await skipToContent.focus();
      await page.keyboard.press("Enter");
      const skipTargetOffsets = await page.evaluate(() => ({
        contentTop: document.querySelector("#main-content")?.getBoundingClientRect().top ?? -1,
        stickyHeaderBottom: document.querySelector("header")?.getBoundingClientRect().bottom ?? -1,
      }));
      expect(skipTargetOffsets.contentTop).toBeGreaterThanOrEqual(skipTargetOffsets.stickyHeaderBottom - 1);

      const memberNav = page.getByRole("navigation", { name: "เมนูสมาชิก" });
      await expect(memberNav.getByRole("link", { name: "รายการของฉัน", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(memberNav.getByRole("link", { name: "เงินกองกลาง", exact: true })).toBeVisible();
      await expect(memberNav.getByRole("button")).toHaveCount(0);
      if (captureScreenshots) {
        await captureUiScreenshot(page, path.join(memberScreenshotDir, "member-payment-detail-390.png"));
      }

      await CohortGroupModel.updateOne({ _id: groupId }, {
        $set: {
          "settings.promptPayEnabled": true,
          "settings.promptPayId": "0812345678",
          "settings.promptPayRecipientName": "กองกลาง มหาวิทยาลัย",
        },
      });
      await page.goto(`/payments/${openPayment._id}`, { waitUntil: "commit" });
      const promptPayQr = page.getByRole("img", { name: "QR PromptPay สำหรับยอดค้าง" });
      await expect(promptPayQr).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("ตรวจสอบชื่อผู้รับเงินให้ตรงกับที่แสดงในแอปธนาคารก่อนยืนยันโอน", { exact: true })).toBeVisible();
      await page.setViewportSize({ width: 820, height: 1180 });
      await expect(promptPayQr).toBeVisible();
      const tabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(tabletOverflow).toBeLessThanOrEqual(1);
      const tabletQrBounds = await promptPayQr.boundingBox();
      const tabletTransferAmountBounds = await page.getByRole("group", { name: "ข้อมูลการโอน" }).locator("p").first().boundingBox();
      expect(tabletQrBounds).not.toBeNull();
      expect(tabletTransferAmountBounds).not.toBeNull();
      expect(tabletTransferAmountBounds!.x).toBeGreaterThanOrEqual(tabletQrBounds!.x + tabletQrBounds!.width - 1);
      if (captureScreenshots) {
        await captureUiScreenshot(page, path.join(memberScreenshotDir, "payment-820x1180.png"), false);
        for (const height of [900, 1000]) {
          await page.setViewportSize({ width: 1440, height });
          await expect(promptPayQr).toBeVisible();
          const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(pageOverflow).toBeLessThanOrEqual(1);
          const desktopQrBounds = await promptPayQr.boundingBox();
          const transferInfo = page.getByRole("group", { name: "ข้อมูลการโอน" });
          const transferAmountBounds = await transferInfo.locator("p").first().boundingBox();
          expect(desktopQrBounds).not.toBeNull();
          expect(transferAmountBounds).not.toBeNull();
          expect(transferAmountBounds!.x).toBeGreaterThanOrEqual(desktopQrBounds!.x + desktopQrBounds!.width - 1);
          await page.waitForTimeout(300);
          await captureUiScreenshot(page, path.join(memberScreenshotDir, `payment-1440x${height}.png`), false);
        }
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(promptPayQr).toBeVisible();
        await page.waitForTimeout(300);
        await captureUiScreenshot(page, path.join(memberScreenshotDir, "payment-390x844.png"), false);
        await captureUiScreenshot(page, path.join(memberScreenshotDir, "payment-390x844-full.png"));
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(promptPayQr).toBeVisible();
      const qrBounds = await promptPayQr.boundingBox();
      expect(qrBounds?.width).toBeGreaterThanOrEqual(190);
      expect(qrBounds?.width).toBeLessThanOrEqual(200);
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const copyPromptPayButton = page.getByRole("button", { name: "คัดลอกเลข PromptPay" });
      const copyAmountButton = page.getByRole("button", { name: "คัดลอกยอด จำนวนเงินโอน" });
      const saveQrLink = page.getByRole("link", { name: "บันทึก QR PromptPay" });
      const [copyIdBounds, copyAmountBounds, saveQrBounds] = await Promise.all([
        copyPromptPayButton.boundingBox(),
        copyAmountButton.boundingBox(),
        saveQrLink.boundingBox(),
      ]);
      expect(Math.abs((copyIdBounds?.y ?? -1) - (copyAmountBounds?.y ?? -2))).toBeLessThanOrEqual(1);
      expect(Math.abs((copyIdBounds?.y ?? -1) - (saveQrBounds?.y ?? -2))).toBeLessThanOrEqual(1);

      await copyPromptPayButton.click();
      await expect(page.locator('p[role="status"][aria-live="polite"]').filter({ hasText: "คัดลอกเลข PromptPayแล้ว" })).toHaveText("คัดลอกเลข PromptPayแล้ว");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("0812345678");
      await copyAmountButton.click();
      await expect(page.locator('p[role="status"][aria-live="polite"]').filter({ hasText: "คัดลอกจำนวนเงินแล้ว" })).toHaveText("คัดลอกจำนวนเงินแล้ว");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("80.00");
      const qrDownloadPromise = page.waitForEvent("download");
      await saveQrLink.click();
      expect((await qrDownloadPromise).suggestedFilename()).toBe("promptpay-qr.png");

      await page.getByRole("link", { name: "โอนแล้ว ไปส่งสลิป" }).click();
      await expect(page).toHaveURL(/#slip-upload-step$/);
      await expect(page.locator("#slip-upload-step")).toBeInViewport();
      const uploadCardOffset = await page.locator("#slip-upload-step").evaluate((element) => ({
        targetTop: element.getBoundingClientRect().top,
        stickyHeaderBottom: document.querySelector("header")?.getBoundingClientRect().bottom ?? -1,
      }));
      expect(uploadCardOffset.targetTop).toBeGreaterThanOrEqual(uploadCardOffset.stickyHeaderBottom - 1);
      await expect(promptPayQr).not.toBeVisible();
      const showPromptPayButton = page.getByRole("button", { name: "แสดง QR และวิธีโอน" });
      await expect(showPromptPayButton).toBeVisible();
      await showPromptPayButton.click();
      await expect(promptPayQr).toBeVisible();
      await page.getByRole("link", { name: "โอนแล้ว ไปส่งสลิป" }).click();

      // Bank-account-only view: no QR missing alert, formatted account number, and digits-only copy.
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const bankViewport = page.viewportSize()!;
      const longBankName = "ธ".repeat(100);
      const longHolderName = "W".repeat(100);
      await CohortGroupModel.updateOne(
        { _id: groupId },
        {
          $set: {
            "settings.promptPayEnabled": false,
            "settings.bankTransferEnabled": true,
            "settings.bankName": longBankName,
            "settings.bankAccountNumber": "1234567890",
            "settings.bankAccountName": longHolderName,
          },
        }
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/payments/${openPayment._id}`, { waitUntil: "commit" });
      await expect(page.getByText("123-4-56789-0", { exact: true })).toBeVisible();
      for (const name of [longBankName, longHolderName]) {
        const field = page.getByText(name, { exact: true });
        await expect(field).toBeVisible();
        const box = await field.boundingBox();
        expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      }
      expect(await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      )).toBeLessThanOrEqual(1);
      await expect(page.getByText("ไม่สามารถสร้าง QR ได้ในขณะนี้")).toHaveCount(0);
      await page.getByRole("button", { name: "คัดลอกเลขบัญชี ธนาคาร" }).click();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("1234567890");
      await page.setViewportSize(bankViewport);

      // Dual-channel view: PromptPay + Bank tabs switch cleanly.
      await CohortGroupModel.updateOne(
        { _id: groupId },
        { $set: { "settings.promptPayEnabled": true } }
      );
      await page.goto(`/payments/${openPayment._id}`, { waitUntil: "commit" });
      const promptPayTab = page.getByRole("tab", { name: "PromptPay (QR)" });
      await expect(promptPayTab).toBeVisible();
      await expect(promptPayTab.locator('img[src="/payment-logos/promptpay.png"]')).toBeVisible();
      const bankTab = page.getByRole("tab", { name: "บัญชีธนาคาร" });
      await expect(bankTab).toBeVisible();
      await bankTab.click();
      await expect(page.getByText("123-4-56789-0", { exact: true })).toBeVisible();
      await CohortGroupModel.updateOne(
        { _id: groupId },
        {
          $set: { "settings.bankTransferEnabled": false },
          $unset: {
            "settings.bankName": 1,
            "settings.bankAccountNumber": 1,
            "settings.bankAccountName": 1,
          },
        }
      );

      const slipFile = page.locator("#slip-file");
      await slipFile.setInputFiles(SLIP_FIXTURE);
      const ocrProgress = page.getByRole("status").filter({ hasText: "กำลังอ่านข้อมูลจากสลิป..." });
      await expect(ocrProgress).toBeVisible({ timeout: 30_000 });
      await expect(ocrProgress).toHaveAttribute("aria-live", "polite");
      await amountInput.fill("0");
      const slipSubmitButton = page.getByRole("button", { name: "ส่งสลิป" });
      await expect(slipSubmitButton).toBeDisabled();
      await expect(page.getByText("กรุณากรอกยอดที่จ่ายมากกว่า ฿0.00 และมีทศนิยมไม่เกิน 2 ตำแหน่ง", { exact: true })).toBeVisible();
      await expect(ocrProgress).toBeHidden();
      await expect(page.getByText("อ่านข้อมูลจากสลิปได้:")).toBeHidden();
      await expect(page.getByText("อ่านข้อมูลจากสลิปไม่สำเร็จ แต่ยังส่งสลิปได้ กรุณากรอกยอดที่จ่ายเอง")).toBeHidden();
      await expect(amountInput).toHaveAttribute("aria-invalid", "true");
      await expect(amountInput).toHaveAttribute("aria-describedby", "paid-amount-error paid-amount-hint paid-amount-review-hint");
      await expect(amountInput).toBeFocused();

      if (originalPromptPayId) {
        await CohortGroupModel.updateOne({ _id: groupId }, { $set: { "settings.promptPayId": originalPromptPayId } });
      } else {
        await CohortGroupModel.updateOne(
        { _id: groupId },
        {
          $unset: {
            "settings.promptPayId": 1,
            "settings.bankName": 1,
            "settings.bankAccountNumber": 1,
            "settings.bankAccountName": 1,
          },
        }
      );
      }
      if (originalPromptPayRecipientName) {
        await CohortGroupModel.updateOne({ _id: groupId }, { $set: { "settings.promptPayRecipientName": originalPromptPayRecipientName } });
      } else {
        await CohortGroupModel.updateOne({ _id: groupId }, { $unset: { "settings.promptPayRecipientName": 1 } });
      }

      const cohortCode = studentId.slice(0, 2);
      await loginAs(context, { email: adminEmail, name: "ผู้ดูแลระบบ", isGroupAdmin: true, cohortCode, status: "active" });
      for (const width of [390, 820, 1440]) {
        await page.setViewportSize({ width, height: width === 820 ? 1180 : width === 1440 ? 1000 : 844 });
        await page.goto(`/admin/${cohortCode}`, { waitUntil: "commit" });
        await page.waitForTimeout(900);
        await expect(page.getByRole("heading", { name: "แดชบอร์ด", level: 1 })).toBeVisible({ timeout: 20_000 });
        await expect(page.getByText(/มีรายการค้างใน \d+ ประเภทงาน/)).toHaveCount(0);
        await expect(page.getByRole("alert").getByText("ยังไม่ได้ตั้งค่าช่องทางรับเงิน")).toBeVisible();
        await expect(page.getByRole("link", { name: "ตั้งค่าช่องทางรับเงิน" })).toHaveAttribute("href", `/admin/${cohortCode}/settings#settings-promptpay`);
        const reviewTask = page.getByRole("link", { name: /^สลิปรอตรวจสอบ / });
        await expect(reviewTask).toBeVisible();
        await expect(reviewTask).toHaveAttribute("href", `/admin/${cohortCode}/payments?status=pending_review`);
        // Overdue is counted across every collection in the shared, parallel test DB, so
        // other specs' fixtures move it — check the tile renders a count, not a specific one.
        const overdueCount = page.getByText("รายการเกินกำหนด", { exact: true }).locator("xpath=following-sibling::*[1]");
        await expect(overdueCount).toHaveText(/^[\d,]+ รายการ$/);
        if (captureScreenshots) {
          await captureUiScreenshot(page, path.join(screenshotDir, `admin-dashboard-${width}.png`));
        }
      }

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/${cohortCode}/payments`, { waitUntil: "commit" });
      await page.waitForTimeout(900);
      const filterToggle = page.getByRole("button", { name: /^ตัวกรอง/ });
      await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator("#payment-filters-panel")).toBeHidden();
      if (captureScreenshots) {
        await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
        await page.screenshot({ path: path.join(screenshotDir, "admin-payment-filters-collapsed-390.png") });
      }
      await filterToggle.focus();
      await page.keyboard.press("Enter");
      await expect(filterToggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByLabel("สถานะ")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(filterToggle).toHaveAttribute("aria-expanded", "false");

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/${cohortCode}/payments?collectionId=${collection._id}&status=pending_review&q=${encodeURIComponent(studentId)}`, { waitUntil: "commit" });
      await page.waitForTimeout(900);
      await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
      await expect(filterToggle).toContainText("กำลังใช้ 3 ตัวกรอง");
      await expect(filterToggle.getByText("ตัวกรอง", { exact: true })).toBeVisible();
      await expect(filterToggle.getByText("รอตรวจสอบ", { exact: true })).toBeVisible();
      await expect(filterToggle.getByText(title, { exact: true })).toBeVisible();
      const queryChip = filterToggle.getByText(`คำค้นหา ${studentId}`, { exact: true });
      await expect(queryChip).toBeVisible();
      expect(await queryChip.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
      await expect(page.locator("#payment-filters-panel")).toBeHidden();
      await expect(page.getByLabel("สถานะ")).toBeHidden();
      await expect(page.getByRole("list", { name: "รายการชำระเงิน" })).toBeVisible();
      await filterToggle.click();
      await expect(filterToggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByLabel("สถานะ")).toBeVisible();
      const mobileList = page.getByRole("list", { name: "รายการชำระเงิน" });
      const reviewCard = mobileList.getByRole("listitem").filter({ hasText: title });
      await expect(mobileList).toBeVisible();
      await expect(reviewCard).toContainText(studentId);
      await expect(reviewCard.getByText("ยอดที่ต้องจ่าย", { exact: true })).toBeVisible();
      await expect(reviewCard.getByText("ยอดที่แจ้ง", { exact: true })).toBeVisible();
      await expect(reviewCard.getByRole("link", { name: "ดูรายละเอียดสลิป" })).toBeVisible();
      if (captureScreenshots) {
        await captureUiScreenshot(page, path.join(screenshotDir, "admin-payments-390.png"));
      }
      const mobileCheckbox = reviewCard.getByRole("checkbox", { name: `เลือกสลิปของ ${memberName}` });
      await expect(mobileCheckbox).toBeEnabled();

      await page.goto(`/admin/${cohortCode}/payments/${payment._id}`);
      await page.getByRole("button", { name: "อนุมัติ" }).click();
      const approveDialog = page.getByRole("dialog");
      const approveAmount = approveDialog.getByLabel("ยอดที่จ่ายจริง (฿)");
      await approveAmount.fill("0");
      await approveDialog.getByRole("button", { name: "ยืนยันอนุมัติ" }).click();
      await expect(approveAmount).toHaveAttribute("aria-invalid", "true");
      await expect(approveAmount).toBeFocused();
      await expect(approveDialog.locator("#approve-amount-error")).toContainText("กรุณากรอกยอดที่จ่ายจริงให้มากกว่า 0 บาท");
      await expect(approveAmount).toHaveAttribute("max", "1000000");
      await approveAmount.fill("12.345");
      await approveDialog.getByRole("button", { name: "ยืนยันอนุมัติ" }).click();
      await expect(approveDialog.locator("#approve-amount-error")).toHaveText("ยอดที่จ่ายจริงต้องมีทศนิยมไม่เกิน 2 ตำแหน่ง");
      await approveAmount.fill("1000000.01");
      await approveDialog.getByRole("button", { name: "ยืนยันอนุมัติ" }).click();
      await expect(approveDialog.locator("#approve-amount-error")).toHaveText("ยอดที่จ่ายจริงต้องไม่เกิน 1,000,000.00 บาท");
      expect((await PaymentModel.findById(payment._id).lean())?.status).toBe("pending_review");
      await page.keyboard.press("Escape");
      await expect(approveDialog).toBeHidden();
      await page.getByRole("button", { name: "ปฏิเสธ", exact: true }).click();
      const rejectDialog = page.getByRole("alertdialog");
      const rejectReason = rejectDialog.getByLabel("เหตุผล");
      const rejectConfirm = rejectDialog.getByRole("button", { name: "ยืนยันปฏิเสธ" });
      await expect(rejectReason).toBeFocused();
      await expect(rejectConfirm).toBeDisabled();
      await page.keyboard.press("Tab");
      await expect(rejectDialog.getByRole("button", { name: "ยกเลิก" })).toBeFocused();
      await rejectReason.fill("เหตุผลทดสอบ");
      await page.keyboard.press("Tab");
      await expect(rejectDialog.getByRole("button", { name: "ยกเลิก" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(rejectConfirm).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(rejectDialog).toBeHidden();
      await page.goto(`/admin/${cohortCode}/payments`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "ตรวจสอบสลิป" })).toBeVisible();

      await page.setViewportSize({ width: 820, height: 1180 });
      await expect(mobileList).toBeVisible();
      await expect(page.getByRole("table")).toBeHidden();
      await expect(page.getByRole("button", { name: /^ตัวกรอง/ })).toBeHidden();
      await expect(page.getByLabel("สถานะ")).toBeVisible();
      if (captureScreenshots) {
        await captureUiScreenshot(page, path.join(screenshotDir, "admin-payments-820.png"));
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      const tableRow = visibleRecord(page, title);
      await expect(tableRow).toBeVisible();
      await expect(page.getByRole("button", { name: /^ตัวกรอง/ })).toBeHidden();
      await expect(page.getByLabel("สถานะ")).toBeVisible();
      if (captureScreenshots) {
        await captureUiScreenshot(page, path.join(screenshotDir, "admin-payments-1440.png"));
      }

      await page.setViewportSize({ width: 390, height: 844 });
      await mobileCheckbox.check();
      await page.getByRole("button", { name: "อนุมัติที่เลือก" }).click();
      const bulkApprovalDialog = page.getByRole("alertdialog");
      await expect(bulkApprovalDialog).toContainText("อนุมัติสลิป 1 รายการ?");
      await bulkApprovalDialog.getByRole("button", { name: "อนุมัติ 1 รายการ" }).click();
      // Approval plus the router refresh can outrun 5s under `next dev` with parallel workers.
      await expect(page.getByText("อนุมัติแล้ว 1 รายการ")).toBeVisible({ timeout: 15_000 });
      const statusViews = page.getByRole("group", { name: "มุมมองรายการชำระเงิน" });
      await statusViews.getByRole("link", { name: /ดูทั้งหมด/ }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohortCode}/payments\\?status=all$`));
      await expect(statusViews.getByRole("link", { name: /ดูทั้งหมด/ })).toHaveAttribute("aria-current", "page");
      const paidCard = page.getByRole("list", { name: "รายการชำระเงิน" }).getByRole("listitem").filter({ hasText: title });
      await expect(paidCard).toContainText("จ่ายแล้ว", { timeout: 15_000 });

      const fresh = await PaymentModel.findById(payment._id).lean();
      expect(fresh?.status).toBe("paid");
    } finally {
      if (originalPromptPayId) {
        await CohortGroupModel.updateOne({ _id: groupId }, { $set: { "settings.promptPayId": originalPromptPayId } });
      } else {
        await CohortGroupModel.updateOne(
        { _id: groupId },
        {
          $unset: {
            "settings.promptPayId": 1,
            "settings.bankName": 1,
            "settings.bankAccountNumber": 1,
            "settings.bankAccountName": 1,
          },
        }
      );
      }
      if (originalPromptPayRecipientName) {
        await CohortGroupModel.updateOne({ _id: groupId }, { $set: { "settings.promptPayRecipientName": originalPromptPayRecipientName } });
      } else {
        await CohortGroupModel.updateOne({ _id: groupId }, { $unset: { "settings.promptPayRecipientName": 1 } });
      }
      await PaymentModel.deleteOne({ _id: payment._id });
      await PaymentModel.deleteOne({ _id: openPayment._id });
      await SlipSubmissionModel.deleteOne({ _id: slip._id });
      await CollectionModel.deleteOne({ _id: collection._id });
      await CollectionModel.deleteOne({ _id: openCollection._id });
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await deleteStudentRecord(studentId);
      await CohortGroupModel.deleteOne({ _id: groupId });
    }
  });

  test("member can replace a pending slip and the previous submission is marked superseded", async ({
    context,
  }) => {
    const studentId = randomStudentId();
    const memberEmail = `e2e-replace-member-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: "E2E Replace Member" });
    await createActiveLinkedMember({ email: memberEmail, name: "E2E Replace Member", studentRecordId });
    await connectE2eDb();
    const member = await UserModel.findOne({ email: memberEmail }).lean();
    const groupId = new mongoose.Types.ObjectId(String(member!.groupId));
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E Replace ${randomUUID()}`,
      amountPerMemberSatang: 10000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [
        {
          userId: member!._id,
          studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
          studentId,
          name: "E2E Replace Member",
        },
      ],
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: member!._id,
      studentRecordId: new mongoose.Types.ObjectId(studentRecordId),
      originalAmountSatang: 10000,
      netAmountDueSatang: 10000,
      status: "pending_review",
    });
    const previous = await SlipSubmissionModel.create({
      groupId,
      paymentId: payment._id,
      userId: member!._id,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: `previous-${randomUUID()}`,
      mimeType: "image/png",
      fileSize: 10,
      submittedPaidAmountSatang: 10000,
    });
    await PaymentModel.updateOne({ _id: payment._id }, { $set: { activeSlipSubmissionId: previous._id } });

    try {
      await loginAs(context, { email: memberEmail, name: "E2E Replace Member", status: "active" });
      const buffer = fs.readFileSync(SLIP_FIXTURE);
      const postReplacement = () =>
        context.request.post(`/api/member/payments/${payment._id}/slip`, {
          multipart: {
            file: { name: "replacement.png", mimeType: "image/png", buffer },
            paidAmountBaht: "100",
          },
        });

      const response = await postReplacement();
      expect(response.status()).toBe(200);
      const freshPayment = await PaymentModel.findById(payment._id).lean();
      expect(freshPayment?.status).toBe("pending_review");
      expect(String(freshPayment?.activeSlipSubmissionId)).not.toBe(String(previous._id));

      const history = await SlipSubmissionModel.find({ paymentId: payment._id }).sort({ createdAt: 1 }).lean();
      expect(history).toHaveLength(2);
      expect(history[0].supersededAt).toBeTruthy();

      const secondResponse = await postReplacement();
      expect(secondResponse.status()).toBe(200);
      expect(await SlipSubmissionModel.countDocuments({ paymentId: payment._id })).toBe(3);
    } finally {
      const submissions = await SlipSubmissionModel.find({ paymentId: payment._id }).lean();
      for (const submission of submissions) {
        try {
          await deleteSlipFile(submission.gridfsFileId);
        } catch {
          // The fixture's previous fake GridFS id intentionally has no file to delete.
        }
      }
      await SlipSubmissionModel.deleteMany({ paymentId: payment._id });
      await PaymentModel.deleteOne({ _id: payment._id });
      await CollectionModel.deleteOne({ _id: collection._id });
      await deleteMockUser(memberEmail);
      await deleteStudentRecord(studentId);
    }
  });
});
