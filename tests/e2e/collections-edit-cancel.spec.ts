import { randomUUID } from "node:crypto";
import { test, expect, type BrowserContext } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { expectDialogFocusContained } from "./helpers/dialog-focus";
import { adminCollectionEditCancelControlsMessages } from "@/i18n/messages/th/admin/admin";
import { setDateInput } from "./helpers/date-input";
import { visibleRecord } from "./helpers/ui";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser, deleteCollectionsByTitle } from "./helpers/billing";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup, seedTestReceivingAccount } from "./helpers/db";
import { AuditLogModel, CohortGroupModel, CollectionModel, NotificationJobModel, PaymentModel, StudentRecordModel, UserModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

function futureDateIso(): string {
  return new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

test.describe("collection edit and cancel", () => {
  test("edits unpaid amount, then previews and cancels with frozen member actions", async ({ page, context, browser }) => {
    // One long scenario of ~30 dev-server round trips (create, edit, cancel, member view, six
    // frozen API calls); none is slow, but together they sit right at the 30s default.
    test.setTimeout(60_000);
    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const memberEmail = `e2e-collection-ops-member-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-collection-ops-admin-${randomUUID()}@ubu.ac.th`;
    const memberName = "สมาชิกทดสอบแก้ไขและยกเลิก";
    const title = `E2E Edit Cancel ${randomUUID()}`;
    const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: memberName });
    await createActiveLinkedMember({ email: memberEmail, name: memberName, studentRecordId });
    await loginAs(context, { email: adminEmail, name: "E2E Collection Admin", isGroupAdmin: true, cohortCode: cohort.cohortCode, status: "active" });

    const restoreReceivingAccount = await seedTestReceivingAccount(cohort.cohortCode);
    let memberContext: BrowserContext | null = null;
    let collectionId = "";
    let paymentId = "";
    try {
      await page.goto(`/admin/${cohort.cohortCode}/collections/new`);
      await page.getByLabel("หัวข้อรายการ").fill(title);
      await page.getByLabel("เหตุผล").fill("ทดสอบการแก้ไขและยกเลิกรายการ");
      await page.getByLabel("จำนวนเงินต่อคน (฿)").fill("100");
      await setDateInput(page, "วันครบกำหนด", futureDateIso());
      await page.getByRole("button", { name: "ตรวจสอบก่อนสร้างรายการ" }).click();
      const createDialog = page.getByRole("alertdialog");
      // The Group admin fixture is a cohort member too (§35), so both are billed.
      await expect(createDialog).toContainText("2 คน");
      await expectDialogFocusContained(page, createDialog);
      await createDialog.getByRole("button", { name: "ยืนยันสร้างรายการ" }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/collections/[a-f0-9]+$`), { timeout: 30_000 });
      collectionId = page.url().split("/").at(-1)!;
      await expect(page.getByRole("heading", { name: title })).toBeVisible();
      await expect(page.getByRole("heading", { name: "การชำระเงินตามเวลา" })).toBeVisible();
      const dangerZone = page.getByRole("region", { name: "โซนอันตราย" });
      await expect(dangerZone.getByRole("button", { name: "ยกเลิกรายการ" })).toHaveClass(/border-destructive\/40/);
      await expect(dangerZone.getByRole("button", { name: "แก้ไขรายการ" })).toHaveCount(0);

      await connectE2eDb();
      // The admin is billed too, so pick the member's own payment explicitly.
      const memberUser = await UserModel.findOne({ email: memberEmail }, { _id: 1 }).lean();
      const payment = await PaymentModel.findOne({ collectionId, groupId: cohort.groupId, userId: memberUser?._id }).lean();
      if (!payment) throw new Error("Created collection did not include the test member");
      paymentId = String(payment._id);

      await page.getByRole("button", { name: "แก้ไขรายการ" }).click();
      const editDialog = page.getByRole("alertdialog");
      await expectDialogFocusContained(page, editDialog);
      await editDialog.getByLabel("จำนวนเงินต่อคน (฿)").fill("150");
      await editDialog.getByRole("button", { name: "ตรวจผลกระทบก่อนบันทึก" }).click();
      await expect(editDialog).toContainText("ยอดของสมาชิกที่ยังไม่จ่ายจะเปลี่ยน 2 รายการ");
      await expect(editDialog).toContainText(adminCollectionEditCancelControlsMessages.empty);
      await editDialog.getByRole("button", { name: "ยืนยันบันทึก" }).click();
      const memberRow = visibleRecord(page, studentId);
      await expect(memberRow).toContainText("150.00");
      await expect(page.getByRole("heading", { name: /สมาชิกที่ยอดเปลี่ยน \(2\)/ })).toBeVisible();
      await expect(page.getByRole("button", { name: "ส่งอีเมลแจ้งเตือนอีกครั้ง" }).first()).toBeVisible();

      await page.getByRole("button", { name: "ยกเลิกรายการ" }).click();
      const cancelDialog = page.getByRole("alertdialog");
      // Neither billed member used credit or carried debt, so nobody is listed for a refund.
      await expect(cancelDialog).toContainText("ไม่มีสมาชิกที่ต้องคืนเครดิตหรือยอดค้าง");
      await expect(cancelDialog).toContainText("สมาชิก 2 คนที่ยังไม่ได้จ่ายเงินสด");
      await expect(cancelDialog).toContainText("สมาชิกที่จ่ายเงินสดแล้ว 0 คน");
      await expectDialogFocusContained(page, cancelDialog);
      await cancelDialog.getByLabel("เหตุผลการยกเลิก (จำเป็น)").fill("ยกเลิกตามคำขอของกลุ่ม");
      const [cancelResponse] = await Promise.all([
        page.waitForResponse((response) =>
          new URL(response.url()).pathname === `/api/admin/${cohort.cohortCode}/collections/${collectionId}/cancel` &&
          response.request().method() === "POST",
        ),
        cancelDialog.getByRole("button", { name: "ยืนยันยกเลิกรายการ" }).click(),
      ]);
      expect(cancelResponse.ok()).toBe(true);

      await expect(page.getByText("ยกเลิกแล้วและล็อกการแก้ไข ประวัติการจ่ายเงินยังอยู่", { exact: true })).toBeVisible();
      await expect(page.getByText("ยกเลิกแล้ว", { exact: true }).first()).toBeVisible();
      // A cancelled collection shows one status on the collection, not on every payment row.
      await expect(memberRow.getByText("ยกเลิกแล้ว", { exact: true })).toHaveCount(0);
      await expect(memberRow.getByRole("button", { name: "ส่งอีเมลแจ้งเตือนอีกครั้ง" })).toHaveCount(0);

      await page.goto(`/admin/${cohort.cohortCode}/payments/${paymentId}`);
      await expect(page.getByRole("heading", { name: "การตัดสินใจ" })).toHaveCount(0);
      await expect(page.getByText("รายการนี้ยกเลิกแล้ว จึงอนุมัติ ปฏิเสธ หรือส่งแจ้งเตือนซ้ำไม่ได้", { exact: true })).toBeVisible();

      memberContext = await browser.newContext();
      await loginAs(memberContext, { email: memberEmail, name: memberName, status: "active" });
      const memberPage = await memberContext.newPage();
      await memberPage.goto(`/payments/${paymentId}`);
      await expect(memberPage.getByText("รายการนี้ถูกยกเลิก จ่ายหรือส่งสลิปไม่ได้แล้ว", { exact: true })).toBeVisible();
      await expect(memberPage.getByText("ยกเลิกแล้ว", { exact: true })).toHaveCount(0);
      await expect(memberPage.getByRole("heading", { name: "แนบสลิปโอนเงิน" })).toHaveCount(0);
      await expect(memberPage.getByRole("button", { name: /ใช้เครดิต/ })).toHaveCount(0);

      await memberPage.goto("/dashboard");
      const cancelledSection = memberPage.locator("details[data-cancelled-collections]");
      await expect(cancelledSection.locator("summary")).toContainText("รายการที่ยกเลิกแล้ว");
      await expect(cancelledSection).not.toHaveAttribute("open");
      await expect(memberPage.getByText(/ยอดรวมที่ต้องจ่าย/)).toHaveCount(0);

      const slipResponse = await memberContext.request.post(`/api/member/payments/${paymentId}/slip`, { multipart: {} });
      const creditResponse = await memberContext.request.post(`/api/member/payments/${paymentId}/apply-credit`);
      const approveResponse = await context.request.post(`/api/admin/${cohort.cohortCode}/payments/${paymentId}/approve`, {
        data: { slipSubmissionId: "a".repeat(24), paidAmountBaht: 150, note: null },
      });
      const rejectResponse = await context.request.post(`/api/admin/${cohort.cohortCode}/payments/${paymentId}/reject`, {
        data: { slipSubmissionId: "a".repeat(24), rejectionReason: "รายการถูกยกเลิกแล้ว" },
      });
      const bulkApproveResponse = await context.request.post(`/api/admin/${cohort.cohortCode}/payments/bulk-approve`, {
        data: { paymentIds: [paymentId], slipSubmissionIds: { [paymentId]: "a".repeat(24) } },
      });
      const resendResponse = await context.request.post(`/api/admin/${cohort.cohortCode}/payments/${paymentId}/resend-notice`);
      expect(slipResponse.status()).toBe(409);
      expect(creditResponse.status()).toBe(409);
      expect(approveResponse.status()).toBe(409);
      expect(rejectResponse.status()).toBe(409);
      expect(bulkApproveResponse.status()).toBe(409);
      expect(resendResponse.status()).toBe(409);
    } finally {
      await memberContext?.close();
      await connectE2eDb();
      if (collectionId) {
        await NotificationJobModel.deleteMany({ collectionId });
        await AuditLogModel.deleteMany({ entityId: collectionId });
        await PaymentModel.deleteMany({ collectionId });
        await CollectionModel.deleteOne({ _id: collectionId });
      } else {
        await restoreReceivingAccount();
      await deleteCollectionsByTitle(title);
      }
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await StudentRecordModel.deleteMany({ groupId: cohort.groupId });
      await deleteStudentRecord(studentId);
      await CohortGroupModel.deleteOne({ _id: cohort.groupId });
    }
  });
});
