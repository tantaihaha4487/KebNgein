import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import mongoose from "mongoose";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { expectDialogFocusContained } from "./helpers/dialog-focus";
import { connectE2eDb, createRandomTestCohort, ensureTestCohort, randomTestCohortCode, registerTestCohortReservationCleanup } from "./helpers/db";
import { deleteMockUser } from "./helpers/billing";
import { CollectionModel, NotificationJobModel, PaymentModel, SlipSubmissionModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { systemAdminsManagerMessages } from "@/i18n/messages/th/admin/system";

registerTestCohortReservationCleanup();

async function expectKeyboardFocusIndicator(page: Page, control: Locator) {
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(control).toBeFocused();
  expect(await control.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.matches(":focus-visible")
      && ((style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none");
  })).toBe(true);
}

async function expectVisibleFocusOnCurrentControl(control: Locator) {
  expect(await control.evaluate((element: HTMLElement) => {
    const style = getComputedStyle(element);
    return element.matches(":focus-visible")
      && ((style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none");
  })).toBe(true);
}

async function expectNoLabelContentNameMismatch(page: Page) {
  await page.addScriptTag({ path: resolve(process.cwd(), "node_modules/axe-core/axe.min.js") });
  const violations = await page.evaluate(async () => {
    type AxeRun = (context: Document, options: { runOnly: string[] }) => Promise<{
      violations: Array<{ id: string; nodes: Array<{ target: string[]; html: string; failureSummary?: string }> }>;
    }>;
    const axe = (window as unknown as { axe?: { run: AxeRun } }).axe;
    if (!axe) throw new Error("axe-core did not load");
    return (await axe.run(document, { runOnly: ["label-content-name-mismatch"] })).violations
      .map((violation) => ({
        id: violation.id,
        nodes: violation.nodes.map(({ target, html, failureSummary }) => ({ target, html, failureSummary })),
      }));
  });
  expect(violations, `axe violations on ${page.url()}`).toEqual([]);
}

async function expectNoSeriousOrCriticalAxe(page: Page) {
  // Axe reads computed colors; wait for the short FadeIn entrance motion so it sees
  // the resting palette instead of text composited midway through a fade.
  await page.waitForTimeout(500);
  await page.addScriptTag({ path: resolve(process.cwd(), "node_modules/axe-core/axe.min.js") });
  const violations = await page.evaluate(async () => {
    type AxeRun = (context: Document) => Promise<{
      violations: Array<{
        id: string;
        impact: string | null;
        nodes: Array<{ target: string[]; failureSummary?: string }>;
      }>;
    }>;
    const axe = (window as unknown as { axe?: { run: AxeRun } }).axe;
    if (!axe) throw new Error("axe-core did not load");
    return (await axe.run(document)).violations
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        nodes: violation.nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      }));
  });
  expect(violations, `serious/critical axe violations on ${page.url()}`).toEqual([]);
}

test.describe("admin accessibility polish", () => {
  test("mobile admin navigation uses one row and keeps the selected cohort's slip count", async ({ page, context }) => {
    test.setTimeout(180_000);
    const cohort = await createRandomTestCohort();
    const otherCohort = await createRandomTestCohort();
    const groupAdminEmail = `e2e-nav-group-${randomUUID()}@ubu.ac.th`;
    const superAdminEmail = `e2e-nav-super-${randomUUID()}@ubu.ac.th`;
    const pendingEmail = `e2e-nav-pending-${randomUUID()}@ubu.ac.th`;
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const otherGroupId = new mongoose.Types.ObjectId(otherCohort.groupId);
    const userId = new mongoose.Types.ObjectId();
    const studentRecordId = new mongoose.Types.ObjectId();
    const studentId = `${cohort.cohortCode}123456789`;
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E Mobile Nav ${randomUUID()}`,
      amountPerMemberSatang: 5000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [{ userId, studentRecordId, studentId, name: "E2E Navigation Member" }],
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId,
      studentRecordId,
      originalAmountSatang: 5000,
      netAmountDueSatang: 5000,
      status: "pending_review",
    });
    const otherCollection = await CollectionModel.create({
      groupId: otherGroupId,
      type: "urgent",
      title: `E2E Selected Cohort ${randomUUID()}`,
      amountPerMemberSatang: 5000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
    });
    const cancelledCollection = await CollectionModel.create({
      groupId: otherGroupId,
      type: "urgent",
      title: `E2E Cancelled Cohort ${randomUUID()}`,
      amountPerMemberSatang: 5000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "cancelled",
    });
    const selectedPayments = await Promise.all([0, 1, 2].map((index) => PaymentModel.create({
      groupId: otherGroupId,
      collectionId: index < 2 ? otherCollection._id : cancelledCollection._id,
      userId: new mongoose.Types.ObjectId(),
      studentRecordId: new mongoose.Types.ObjectId(),
      originalAmountSatang: 5000,
      netAmountDueSatang: 5000,
      status: "pending_review",
    })));
    await UserModel.create({
      googleId: `mock-${pendingEmail}`,
      email: pendingEmail,
      name: "E2E Mobile Nav Pending User",
      status: "pending",
      isMockUser: true,
    });

    async function assertSingleLineTrigger(
      expectedNavigationName: "เมนูรุ่น" | "เมนูระบบ",
      expectedSlipCount?: string,
    ) {
      const navigation = page.getByRole("navigation", { name: expectedNavigationName });
      const labels = navigation.locator("[data-mobile-nav-label]");
      await expect(labels).toHaveCount(1);
      for (const label of await labels.all()) {
        const layout = await label.evaluate((element: HTMLElement) => {
          const style = getComputedStyle(element);
          return {
            whiteSpace: style.whiteSpace,
            textOverflow: style.textOverflow,
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            scrollHeight: element.scrollHeight,
            clientHeight: element.clientHeight,
            height: element.getBoundingClientRect().height,
            lineHeight: style.lineHeight === "normal" ? Number.parseFloat(style.fontSize) * 1.2 : Number.parseFloat(style.lineHeight),
          };
        });
        expect(layout.whiteSpace).toBe("nowrap");
        expect(layout.textOverflow).not.toBe("ellipsis");
        expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
        expect(layout.scrollHeight).toBeLessThanOrEqual(layout.clientHeight + 1);
        expect(layout.height).toBeLessThanOrEqual(layout.lineHeight + 2);
      }
      const trigger = navigation.getByRole("button");
      await expect(trigger).toBeVisible();
      if (expectedSlipCount !== undefined) {
        await expect(navigation.locator("[data-mobile-pending-slip-count]")).toHaveText(expectedSlipCount);
      } else {
        await expect(navigation.locator("[data-mobile-pending-slip-count]")).toHaveCount(0);
      }

      await trigger.click();
      // Base UI renders the menu in a portal outside the navigation landmark.
      const menuItems = page.getByRole("menuitem");
      if (expectedNavigationName === "เมนูรุ่น") {
        await expect(menuItems.first()).toContainText("ตรวจสอบสลิป");
      }
      for (const label of await navigation.locator("[data-mobile-menu-label]:visible").all()) {
        const layout = await label.evaluate((element: HTMLElement) => {
          const style = getComputedStyle(element);
          return {
            whiteSpace: style.whiteSpace,
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            height: element.getBoundingClientRect().height,
            lineHeight: style.lineHeight === "normal" ? Number.parseFloat(style.fontSize) * 1.2 : Number.parseFloat(style.lineHeight),
          };
        });
        expect(layout.whiteSpace).toBe("nowrap");
        expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
        expect(layout.height).toBeLessThanOrEqual(layout.lineHeight + 2);
      }
      await page.keyboard.press("Escape");
    }

    try {
      await page.setViewportSize({ width: 360, height: 844 });
      await loginAs(context, { email: groupAdminEmail, name: "E2E Group Nav", isGroupAdmin: true, cohortCode: cohort.cohortCode, status: "active" });
      const cohortRoutes = [
        `/admin/${cohort.cohortCode}`,
        `/admin/${cohort.cohortCode}/payments`,
        `/admin/${cohort.cohortCode}/collections`,
        `/admin/${cohort.cohortCode}/balance`,
        `/admin/${cohort.cohortCode}/members`,
        `/admin/${cohort.cohortCode}/students`,
        `/admin/${cohort.cohortCode}/notifications`,
        `/admin/${cohort.cohortCode}/settings`,
      ];
      for (const width of [360, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        for (const route of cohortRoutes) {
          await page.goto(route);
          await assertSingleLineTrigger("เมนูรุ่น", "1");
        }
      }

      await loginAs(context, {
        email: superAdminEmail,
        name: "E2E Super Nav",
        isSuperAdmin: true,
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });
      const systemRoutes = [
        "/admin",
        "/admin/system/pending",
        "/admin/system/cohorts",
        "/admin/system/students",
        "/admin/system/batches",
        "/admin/system/batches/new",
        "/admin/system/admins",
        "/admin/system/settings",
      ];
      for (const width of [360, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        for (const route of systemRoutes) {
          await page.goto(route);
          await assertSingleLineTrigger("เมนูระบบ");
        }
      }
      for (const route of [`/admin/${cohort.cohortCode}`, `/admin/${otherCohort.cohortCode}`]) {
        await page.goto(route);
        await assertSingleLineTrigger("เมนูรุ่น", route.includes(otherCohort.cohortCode) ? "2" : "1");
      }
    } finally {
      await PaymentModel.deleteOne({ _id: payment._id });
      await PaymentModel.deleteMany({ _id: { $in: selectedPayments.map(({ _id }) => _id) } });
      await CollectionModel.deleteOne({ _id: collection._id });
      await CollectionModel.deleteOne({ _id: otherCollection._id });
      await CollectionModel.deleteOne({ _id: cancelledCollection._id });
      await UserModel.deleteOne({ email: pendingEmail, isMockUser: true });
      await deleteMockUser(groupAdminEmail);
      await deleteMockUser(superAdminEmail);
    }
  });

  test("desktop notification history keeps the created-date column in view", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-notification-table-${randomUUID()}@ubu.ac.th`;
    const recipientEmail = `e2e-notify-${randomUUID().slice(0, 8)}@notifications.ubu.ac.th`;
    const job = await NotificationJobModel.create({
      groupId: new mongoose.Types.ObjectId(cohort.groupId),
      type: "admin_slip_submitted",
      status: "failed",
      recipientEmail,
    });

    try {
      await loginAs(context, { email: adminEmail, name: "E2E Notification Table", isSuperAdmin: true, status: "active" });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(`/admin/${cohort.cohortCode}/notifications`);

      await expect(page.getByRole("columnheader", { name: "วันที่สร้าง" })).toBeVisible();
      await expect(page.getByRole("columnheader", { name: "การดำเนินการ" })).toBeVisible();
      const recipientRow = page.getByRole("row").filter({ hasText: recipientEmail });
      const renderedEmail = recipientRow.getByTitle(recipientEmail);
      await expect(renderedEmail).toHaveAttribute("aria-label", recipientEmail);
      await expect(renderedEmail).toHaveText(recipientEmail);
      expect(await renderedEmail.locator("wbr").count()).toBeGreaterThan(2);
      const tableRegion = page.locator('[data-slot="table-container"]');
      expect(await tableRegion.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    } finally {
      await NotificationJobModel.deleteOne({ _id: job._id });
      await deleteMockUser(adminEmail);
    }
  });

  test("system switches and batch cohort selectors have visible phone-sized controls", async ({ page, context }, testInfo) => {
    const adminEmail = `e2e-accessibility-controls-${randomUUID()}@ubu.ac.th`;
    const cohort = await createRandomTestCohort();
    await loginAs(context, { email: adminEmail, name: "E2E Accessibility Admin", isSuperAdmin: true, status: "active" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/system/settings");

    const switches = page.getByRole("switch");
    // Every switch on the page, however many sections add one.
    await expect(switches.first()).toBeVisible();
    for (const control of await switches.all()) {
      const box = await control.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(24);
    }
    await expectKeyboardFocusIndicator(page, switches.first());

    await page.goto("/admin/system/batches/new");
    const checkbox = page.getByRole("checkbox", { name: new RegExp(`รุ่น ${cohort.cohortCode}`) });
    await expect(checkbox).toBeVisible();
    await expect(checkbox).not.toBeChecked();
    for (const cohortCheckbox of await page.getByRole("checkbox").all()) {
      await expect(cohortCheckbox).not.toBeChecked();
    }
    const checkboxBox = await checkbox.boundingBox();
    expect(checkboxBox?.width).toBeGreaterThanOrEqual(22);
    expect(checkboxBox?.height).toBeGreaterThanOrEqual(22);
    await expectKeyboardFocusIndicator(page, checkbox);
    await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
    await page.screenshot({ path: testInfo.outputPath("batch-new-none-selected-390.png"), fullPage: true });

    await page.goto("/admin");
    const cohortSwitcher = page.getByRole("button", { name: /^ทุกรุ่น/ });
    await cohortSwitcher.focus();
    await page.keyboard.press("Enter");
    const allCohortsItem = page.getByRole("menuitem", { name: "ทุกรุ่น" });
    await expect(allCohortsItem).toBeFocused();
    await expectVisibleFocusOnCurrentControl(allCohortsItem);
  });

  test("finance and admin tabs show a visible keyboard focus ring", async ({ page, context }) => {
    const adminEmail = `e2e-accessibility-tabs-${randomUUID()}@ubu.ac.th`;
    const cohortCode = randomTestCohortCode();
    await loginAs(context, { email: adminEmail, name: "E2E Accessibility Tabs", isSuperAdmin: true, cohortCode, status: "active" });
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto(`/admin/${cohortCode}/balance`);
    await expectKeyboardFocusIndicator(page, page.getByRole("tab", { name: "ยอดคงเหลือ" }));
    await expectKeyboardFocusIndicator(page, page.getByRole("tabpanel"));

    await page.goto("/admin/system/admins");
    await expectKeyboardFocusIndicator(page, page.getByRole("tab", { name: systemAdminsManagerMessages.copy.trim() }));
    await expectKeyboardFocusIndicator(page, page.getByRole("tabpanel"));
  });

  test("collection tabs and date inputs show visible keyboard focus", async ({ page, context }) => {
    const adminEmail = `e2e-accessibility-forms-${randomUUID()}@ubu.ac.th`;
    const cohortCode = randomTestCohortCode();
    await loginAs(context, { email: adminEmail, name: "E2E Accessibility Forms", isSuperAdmin: true, cohortCode, status: "active" });
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto(`/admin/${cohortCode}/collections/new`);
    await expectKeyboardFocusIndicator(page, page.getByRole("tab", { name: "เก็บเงินด่วน" }));
    await expectKeyboardFocusIndicator(page, page.getByRole("tabpanel"));
    const urgentDueDate = page.getByLabel("วันครบกำหนด");
    await expectKeyboardFocusIndicator(page, urgentDueDate);
    expect(await urgentDueDate.evaluate((element) => getComputedStyle(element).outlineWidth)).toBe("3px");

    await page.goto("/admin/system/batches/new");
    const batchDueDate = page.getByLabel("วันครบกำหนด");
    await page.waitForLoadState("networkidle");
    await expect(batchDueDate).toBeVisible();
    await expect(batchDueDate).toBeEnabled();
    await expectKeyboardFocusIndicator(page, batchDueDate);
    expect(await batchDueDate.evaluate((element) => getComputedStyle(element).outlineWidth)).toBe("3px");
  });

  test("admin nav and work-queue links pass axe label-content-name-mismatch", async ({ page, context }, testInfo) => {
    test.setTimeout(180_000);
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-accessibility-axe-${randomUUID()}@ubu.ac.th`;
    const pendingEmail = `e2e-accessibility-axe-pending-${randomUUID()}@ubu.ac.th`;
    await connectE2eDb();
    await UserModel.create({
      googleId: `mock-${pendingEmail}`,
      email: pendingEmail,
      name: "E2E Axe Pending User",
      status: "pending",
      isMockUser: true,
    });
    const failedJob = await NotificationJobModel.create({
      groupId: new mongoose.Types.ObjectId(cohort.groupId),
      type: "admin_slip_submitted",
      status: "failed",
      recipientEmail: `e2e-accessibility-axe-${randomUUID()}@ubu.ac.th`,
    });

    try {
      await loginAs(context, { email: adminEmail, name: "E2E Accessibility Axe", isSuperAdmin: true, cohortCode: cohort.cohortCode, status: "active" });
      const routes = [
        "/admin",
        `/admin/${cohort.cohortCode}`,
        "/admin/system/batches",
        "/admin/system/batches/new",
        "/admin/system/admins",
        "/admin/system/settings",
        "/admin/system/cohorts",
        "/admin/system/pending",
        "/admin/system/students",
      ];
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        for (const route of routes) {
          await page.goto(route);
          await expect(page.locator("#main-content")).toBeVisible();
          if (width === 390 && route === "/admin") {
            const nav = page.getByRole("navigation", { name: "เมนูระบบ" });
            const menuTrigger = nav.getByRole("button");
            await expect(menuTrigger).toBeVisible();
            const label = nav.locator("[data-mobile-nav-label]");
            await expect(label).toHaveCount(1);
            const labelLayout = await label.evaluate((element) => {
              const style = getComputedStyle(element);
              return {
                textOverflow: style.textOverflow,
                scrollWidth: element.scrollWidth,
                clientWidth: element.clientWidth,
                scrollHeight: element.scrollHeight,
                clientHeight: element.clientHeight,
              };
            });
            expect(labelLayout.textOverflow).not.toBe("ellipsis");
            expect(labelLayout.scrollWidth).toBeLessThanOrEqual(labelLayout.clientWidth + 1);
            expect(labelLayout.scrollHeight).toBeLessThanOrEqual(labelLayout.clientHeight + 1);
            await menuTrigger.click();
            // The menu popup is portalled outside the navigation landmark.
            await expect(page.getByRole("menuitem", { name: /คำขอรอตรวจสอบ/ })).toBeVisible();
            await page.keyboard.press("Escape");
            await page.evaluate(() => document.querySelector("nextjs-portal")?.remove());
            await page.screenshot({ path: testInfo.outputPath("super-admin-nav-pending-390.png"), fullPage: true });
          }
          await expectNoLabelContentNameMismatch(page);
        }
      }
    } finally {
      await NotificationJobModel.deleteOne({ _id: failedJob._id });
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });

  test("review dialogs contain keyboard focus and audited admin/member pages have no serious axe issues", async ({ page, context }) => {
    test.setTimeout(240_000);
    const groupId = new mongoose.Types.ObjectId(await ensureTestCohort("66"));
    const adminEmail = `e2e-modal-a11y-${randomUUID()}@ubu.ac.th`;
    const pendingEmail = `e2e-modal-a11y-pending-${randomUUID()}@ubu.ac.th`;
    const adminId = await loginAs(context, {
      email: adminEmail,
      name: "E2E Modal Accessibility",
      isSuperAdmin: true,
      isGroupAdmin: true,
      cohortCode: "66",
      status: "active",
    });
    const admin = await UserModel.findById(adminId).lean();
    if (!admin?.studentRecordId) throw new Error("The group-admin fixture needs a linked student record");
    const studentRecord = new mongoose.Types.ObjectId(String(admin.studentRecordId));
    const studentId = (await StudentRecordModel.findById(studentRecord, { studentId: 1 }).lean())?.studentId ?? "66123456789";
    const collection = await CollectionModel.create({
      groupId,
      type: "urgent",
      title: `E2E Modal Accessibility ${randomUUID()}`,
      amountPerMemberSatang: 5000,
      dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: "active",
      memberSnapshot: [{
        userId: admin._id,
        studentRecordId: studentRecord,
        studentId,
        name: admin.name,
      }],
    });
    const payment = await PaymentModel.create({
      groupId,
      collectionId: collection._id,
      userId: admin._id,
      studentRecordId: studentRecord,
      originalAmountSatang: 5000,
      netAmountDueSatang: 5000,
      status: "pending_review",
    });
    const slip = await SlipSubmissionModel.create({
      groupId,
      paymentId: payment._id,
      userId: admin._id,
      gridfsFileId: new mongoose.Types.ObjectId(),
      fileHash: `modal-a11y-${randomUUID()}`,
      mimeType: "image/png",
      fileSize: 10,
      submittedPaidAmountSatang: 5000,
      // Bulk approval requires a readable slip QR; a unique reference keeps runs independent.
      qrTransaction: { bankCode: "004", referenceId: `a11y${randomUUID().replaceAll("-", "").slice(0, 20)}` },
    });
    await PaymentModel.updateOne({ _id: payment._id, groupId }, { $set: { activeSlipSubmissionId: slip._id } });
    await UserModel.create({
      googleId: `mock-${pendingEmail}`,
      email: pendingEmail,
      name: "E2E Modal Pending User",
      status: "pending",
      isMockUser: true,
      submittedStudentId: "66123456789",
      submittedCohortCode: "66",
    });

    try {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 900 });

        await page.goto("/admin/66");
        await expect(page.locator("#main-content")).toBeVisible();
        await expectNoSeriousOrCriticalAxe(page);

        await page.goto("/admin/66/payments");
        await expect(page.getByRole("heading", { name: "ตรวจสอบสลิป" })).toBeVisible();
        await expectNoSeriousOrCriticalAxe(page);
        await page.getByRole("button", { name: /เลือกยอดตรงทั้งหมด \(1\)/ }).click();
        await page.getByRole("button", { name: "อนุมัติที่เลือก" }).click();
        const bulkDialog = page.getByRole("alertdialog");
        await expectDialogFocusContained(page, bulkDialog);
        await expectNoSeriousOrCriticalAxe(page);
        await bulkDialog.getByRole("button", { name: "กลับไปตรวจสอบ" }).click();

        await page.goto(`/admin/66/payments/${payment._id}`);
        await page.getByRole("button", { name: "อนุมัติ", exact: true }).click();
        const approveDialog = page.getByRole("dialog");
        await expectDialogFocusContained(page, approveDialog);
        await expectNoSeriousOrCriticalAxe(page);
        await approveDialog.getByRole("button", { name: "ปิด" }).click();

        await page.getByRole("button", { name: "ปฏิเสธ", exact: true }).click();
        const paymentRejectDialog = page.getByRole("alertdialog");
        await expectDialogFocusContained(page, paymentRejectDialog);
        await expectNoSeriousOrCriticalAxe(page);
        await paymentRejectDialog.getByRole("button", { name: "ยกเลิก" }).click();

        await page.goto("/admin/system/pending");
        await expectNoSeriousOrCriticalAxe(page);
        await page.getByRole("button", { name: /ปฏิเสธคำขอ/ }).first().click();
        const userRejectDialog = page.getByRole("dialog");
        await expectDialogFocusContained(page, userRejectDialog);
        await expectNoSeriousOrCriticalAxe(page);
        await userRejectDialog.getByRole("button", { name: "ยกเลิก" }).click();

        await page.goto(`/payments/${payment._id}`);
        await expect(page.getByRole("heading", { name: collection.title })).toBeVisible();
        await expectNoSeriousOrCriticalAxe(page);
      }
    } finally {
      await SlipSubmissionModel.deleteOne({ _id: slip._id, groupId });
      await PaymentModel.deleteOne({ _id: payment._id, groupId });
      await CollectionModel.deleteOne({ _id: collection._id, groupId });
      await deleteMockUser(pendingEmail);
      await deleteMockUser(adminEmail);
    }
  });
});
