import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { memberDashboardPageMessages } from "@/i18n/messages/th/member/app";
import { loginAs } from "./helpers/login";
import { clickUntilVisible, visibleRecord } from "./helpers/ui";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser, deleteCollectionsByTitle, setUserBalance } from "./helpers/billing";
import { randomTestStudentId, seedTestReceivingAccount } from "./helpers/db";

// Exercises member slip submission, access by owners and admins, and the
// admin review and export of a collection with an existing payment.

const SLIP_FIXTURE = path.join(__dirname, "..", "..", "src", "app", "icon.png");

function randomStudentId(): string {
  return randomTestStudentId();
}

test.describe("smoke", () => {
  test("landing page renders the Google sign-in gate for a signed-out visitor", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "เข้าสู่ระบบด้วย Google" })).toBeVisible();
    await expect(page.getByText("@ubu.ac.th")).toBeVisible();
  });

  test.describe.serial("member payment submission and slip privacy (shared eligible-member pool)", () => {
    test.beforeEach(({}, testInfo) => {
      test.skip(
        testInfo.project.name !== "desktop-chromium",
        "collection creation touches the shared global eligible-member pool — run once"
      );
    });

    test("member can submit a slip against a due collection, and only the owner/admin can retrieve it", async ({
      page,
      context,
      browser,
    }) => {
      test.setTimeout(180_000);
      // A Thai title exercises the CSV export's Unicode filename.
      const collectionTitle = `ค่ากิจกรรม E2E Smoke ${randomUUID()}`;
      const studentId = randomStudentId();
      const cohortCode = studentId.slice(0, 2);
      const adminEmail = `e2e-smoke-admin-${randomUUID()}@ubu.ac.th`;
      const memberEmail = `e2e-smoke-payer-${randomUUID()}@ubu.ac.th`;
      const outsiderEmail = `e2e-smoke-outsider-${randomUUID()}@ubu.ac.th`;
      const crossCohortAdminEmail = `e2e-smoke-cross-admin-${randomUUID()}@ubu.ac.th`;
      const crossCohortCode = cohortCode === "00" ? "01" : "00";

      const studentRecordId = await createAvailableStudentRecord({
        studentId,
        fullName: "E2E Smoke Payer",
      });
      await createActiveLinkedMember({ email: memberEmail, name: "E2E Smoke Payer", studentRecordId });

      const restoreReceivingAccount = await seedTestReceivingAccount(cohortCode);
      try {
        // Admin creates an urgent collection the seeded member owes money on.
        await loginAs(context, {
          email: adminEmail,
          name: "E2E Smoke Admin",
          isGroupAdmin: true,
          cohortCode,
          status: "active",
        });
        await page.goto(`/admin/${cohortCode}/collections/new`);
        await page.waitForLoadState("networkidle");
        await page.getByLabel("หัวข้อรายการ").fill(collectionTitle);
        await page.getByLabel("เหตุผล").fill("E2E smoke test reason");
        await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("100");
        const confirmDialog = page.getByRole("alertdialog");
        await clickUntilVisible(page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }), confirmDialog);
        /*
          Deliberately a single click, not a retry loop. The dialog is already open and
          hydrated by this point, so there is no click to retry — and the previous
          click-then-assert-URL-within-1s loop made every slow navigation fire another
          click, creating a duplicate collection each time. Creating a collection bills
          every eligible member one payment at a time and then dev-compiles the detail
          route, which routinely takes longer than a second, so the URL gets the default
          expect timeout instead.
        */
        await confirmDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();
        await expect(page).toHaveURL(new RegExp(`/admin/${cohortCode}/collections/[a-f0-9]+$`), { timeout: 30_000 });
        const collectionId = page.url().match(new RegExp(`/admin/${cohortCode}/collections/([a-f0-9]+)$`))?.[1];

        // This debt is created after the open payment snapshot, so it belongs to the
        // next collection and must remain separate from the amount due right now.
        await setUserBalance(memberEmail, -15000);

        // Member logs in (replaces the admin session cookie in this context)
        // and follows the dashboard link straight into the payment page.
        await loginAs(context, { email: memberEmail, name: "E2E Smoke Payer", status: "active", cohortCode });
        await page.goto("/dashboard");
        const paymentLink = page.getByRole("link", { name: new RegExp(collectionTitle) });
        await expect(paymentLink).toContainText(memberDashboardPageMessages.text8);
        await expect(page.getByText("ยอดที่ต้องจ่ายจากรายการปัจจุบัน", { exact: true })).toBeVisible();
        await expect(page.getByText("หนี้ส่วนตัวที่จะนำไปรวมในรายการถัดไป", { exact: true })).toBeVisible();
        await paymentLink.click();
        await expect(page.getByRole("heading", { name: collectionTitle })).toBeVisible({ timeout: 30_000 });
        const paymentPath = new URL(page.url()).pathname;
        const projectViewport = page.viewportSize();
        await page.setViewportSize({ width: 390, height: 844 });

        const submitButton = page.getByRole("button", { name: "ส่งสลิป" });
        const paidAmount = page.getByLabel("ยอดที่จ่ายจริง (฿)");
        // The amount field only appears once a slip has been read.
        await expect(paidAmount).toHaveCount(0);
        await expect(submitButton).toBeDisabled();
        await expect(page.getByText("1 โอนเงิน", { exact: true })).toBeVisible();
        await expect(page.getByText("2 แนบสลิปโอนเงิน", { exact: true })).toBeVisible();

        const fileInput = page.locator("#slip-file");
        for (let tab = 0; tab < 30; tab += 1) {
          if (await fileInput.evaluate((element) => document.activeElement === element)) break;
          await page.keyboard.press("Tab");
        }
        await expect(fileInput).toBeFocused();
        const dropzone = fileInput.locator("xpath=..");
        const keyboardFocusRing = await dropzone.evaluate((element) => getComputedStyle(element).boxShadow);
        expect(keyboardFocusRing).not.toBe("none");
        const focusScreenshotDir = path.resolve(
          __dirname,
          "../../artifacts/ui-ux-loop/iteration-5/desktop-chromium",
        );
        fs.mkdirSync(focusScreenshotDir, { recursive: true });
        await page.screenshot({
          path: path.join(focusScreenshotDir, "member-slip-upload-keyboard-focus-390.png"),
          fullPage: true,
          animations: "disabled",
        });

        const [fileChooser] = await Promise.all([
          page.waitForEvent("filechooser"),
          page.getByRole("button", { name: /ไฟล์สลิป/ }).click(),
        ]);
        await fileChooser.setFiles(SLIP_FIXTURE);
        await expect(page.getByRole("img", { name: "ตัวอย่างสลิป" })).toBeVisible({ timeout: 5_000 });

        // OCR runs client-side against the (non-slip) fixture image and
        // finds no amount — advisory-only, so the member types or picks one
        // and submission is not blocked.
        await page.getByRole("button", { name: /ใช้ยอดค้าง/ }).click();
        await expect(paidAmount).toHaveValue("100");
        await expect(submitButton).toBeEnabled({ timeout: 30_000 });

        const slipRoute = "**/api/member/payments/*/slip";
        const rejectAsPlatform413 = async (
          route: import("@playwright/test").Route
        ) => {
          await route.fulfill({
            status: 413,
            contentType: "text/html",
            body: "<html><body>Payload Too Large</body></html>",
          });
        };
        await page.route(slipRoute, rejectAsPlatform413);
        await submitButton.click();
        await expect(
          page.getByText("ไฟล์ใหญ่เกิน 4 MB กรุณาเลือกรูปที่เล็กกว่านี้")
        ).toBeVisible();
        await page.unroute(slipRoute, rejectAsPlatform413);

        await expect(submitButton).toBeEnabled({ timeout: 20_000 });
        await submitButton.click();

        await expect(page.getByText("แอดมินกำลังตรวจสลิป ไม่ต้องโอนซ้ำ")).toBeVisible({ timeout: 30_000 });
        // A successful submit closes the sheet back to the dashboard; the slip link lives on the full page.
        await page.goto(paymentPath);
        const slipLink = page.getByRole("link", { name: /฿\s*100\.00/ });
        await expect(slipLink).toBeVisible();
        const slipHref = await slipLink.getAttribute("href");
        expect(slipHref).toMatch(/^\/api\/slips\/[a-f0-9]+\/file$/);

        // Owner can retrieve their own slip.
        const ownerResponse = await context.request.get(slipHref!);
        expect(ownerResponse.status()).toBe(200);

        // An unrelated, unauthenticated-to-this-payment member cannot —
        // must 404 (not 403), per the slip-privacy boundary in AGENTS.md.
        const outsiderContext = await browser.newContext();
        try {
          await loginAs(outsiderContext, { email: outsiderEmail, name: "E2E Smoke Outsider", status: "active" });
          const outsiderResponse = await outsiderContext.request.get(slipHref!);
          expect(outsiderResponse.status()).toBe(404);
        } finally {
          await outsiderContext.close();
        }

        // A Group admin of the payment's cohort may inspect the slip, while an
        // admin assigned to a different cohort gets the same privacy-preserving 404.
        await loginAs(context, {
          email: adminEmail,
          name: "E2E Smoke Admin",
          isGroupAdmin: true,
          cohortCode,
          status: "active",
        });
        const sameCohortAdminResponse = await context.request.get(slipHref!);
        expect(sameCohortAdminResponse.status()).toBe(200);
        expect(sameCohortAdminResponse.headers()["content-type"]).toContain("image/png");

        const crossCohortAdminContext = await browser.newContext();
        try {
          await loginAs(crossCohortAdminContext, {
            email: crossCohortAdminEmail,
            name: "E2E Smoke Cross-cohort Admin",
            isGroupAdmin: true,
            cohortCode: crossCohortCode,
            status: "active",
          });
          const crossCohortResponse = await crossCohortAdminContext.request.get(slipHref!);
          expect(crossCohortResponse.status()).toBe(404);
        } finally {
          await crossCohortAdminContext.close();
        }

        // The review page previously crashed on existing payments when its
        // collection query omitted a required field. Restore the admin session
        // and check that the submitted payment appears.
        // The review table only renders at xl; below that it is a card list, so the 390px
        // viewport from the slip-upload checks would leave every `tbody tr` hidden.
        if (projectViewport) await page.setViewportSize(projectViewport);
        await page.goto(`/admin/${cohortCode}/payments`);
        await expect(page.getByRole("heading", { name: "ตรวจสอบสลิป" })).toBeVisible({ timeout: 30_000 });
        // Scoped by studentId too: the collection applies to every eligible
        // member in the shared test DB (see admin-collections.spec.ts's own
        // note on this), so a leftover member from another test running in
        // parallel can add a second row for the same collection title.
        await expect(
          visibleRecord(page, collectionTitle).filter({ hasText: studentId })
        ).toBeVisible();

        // The Thai title previously caused the Content-Disposition header to throw.
        expect(collectionId).toBeTruthy();
        const exportResponse = await context.request.get(`/api/admin/${cohortCode}/collections/${collectionId}/export`);
        expect(exportResponse.status()).toBe(200);
        expect(exportResponse.headers()["content-disposition"]).toMatch(/filename\*=UTF-8''/);
      } finally {
        await restoreReceivingAccount();
        await deleteCollectionsByTitle(collectionTitle);
        await deleteMockUser(memberEmail);
        await deleteMockUser(outsiderEmail);
        await deleteMockUser(crossCohortAdminEmail);
        await deleteStudentRecord(studentId);
      }
    });
  });
});
