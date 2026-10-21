import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect, type Page } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId, registerTestCohortReservationCleanup } from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteCollectionsByTitle, deleteMockUser } from "./helpers/billing";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

async function visibleRowCount(page: Page, query: string): Promise<number> {
  const tables = page.locator("table:visible");
  for (let index = 0; index < await tables.count(); index += 1) {
    const rowCount = await tables.nth(index).locator("tbody tr").filter({ hasText: query }).count();
    if (rowCount > 0) return rowCount;
  }
  return page.locator('[data-slot="row-card"]:visible').filter({ hasText: query }).count();
}

async function visiblePaymentNames(page: Page, memberNames: string[]): Promise<string[]> {
  const mobileRows = page.getByRole("list", { name: "รายการชำระเงิน" }).getByRole("listitem");
  const rows = await mobileRows.count() > 0 ? mobileRows : page.locator("table:visible tbody tr");
  const rowTexts = await rows.allTextContents();
  return rowTexts.map((text) => {
    const name = memberNames.find((candidate) => text.includes(candidate));
    if (!name) throw new Error(`Could not identify payment row in: ${text}`);
    return name;
  });
}

test.describe("admin list pagination", () => {
  test("payment review opens on the cohort-scoped slip queue and offers all statuses", async ({ page, context }) => {
    const cohort = await createRandomTestCohort();
    const otherCohort = await createRandomTestCohort();
    const adminEmail = `e2e-payment-queue-${randomUUID()}@ubu.ac.th`;
    const token = randomUUID();
    const groupId = new mongoose.Types.ObjectId(cohort.groupId);
    const otherGroupId = new mongoose.Types.ObjectId(otherCohort.groupId);
    const members = [
      { name: `E2E Pending ${token}`, studentId: randomTestStudentId(cohort.cohortCode), status: "pending_review" as const },
      { name: `E2E Unpaid A ${token}`, studentId: randomTestStudentId(cohort.cohortCode), status: "unpaid" as const },
      { name: `E2E Unpaid B ${token}`, studentId: randomTestStudentId(cohort.cohortCode), status: "unpaid" as const },
    ].map((member) => ({ ...member, userId: new mongoose.Types.ObjectId(), studentRecordId: new mongoose.Types.ObjectId() }));
    const otherMember = { userId: new mongoose.Types.ObjectId(), studentRecordId: new mongoose.Types.ObjectId(), studentId: randomTestStudentId(otherCohort.cohortCode), name: `E2E Other ${token}` };
    const [collection, otherCollection] = await Promise.all([
      CollectionModel.create({
        groupId,
        type: "urgent",
        title: `E2E Queue ${token}`,
        amountPerMemberSatang: 5000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: members.map(({ name, studentId, userId, studentRecordId }) => ({ name, studentId, userId, studentRecordId })),
      }),
      CollectionModel.create({
        groupId: otherGroupId,
        type: "urgent",
        title: `E2E Other Queue ${token}`,
        amountPerMemberSatang: 5000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{ name: otherMember.name, studentId: otherMember.studentId, userId: otherMember.userId, studentRecordId: otherMember.studentRecordId }],
      }),
    ]);
    await Promise.all([
      PaymentModel.insertMany(members.map((member) => ({
        groupId,
        collectionId: collection._id,
        userId: member.userId,
        studentRecordId: member.studentRecordId,
        originalAmountSatang: 5000,
        netAmountDueSatang: 5000,
        status: member.status,
      }))),
      PaymentModel.create({
        groupId: otherGroupId,
        collectionId: otherCollection._id,
        userId: otherMember.userId,
        studentRecordId: otherMember.studentRecordId,
        originalAmountSatang: 5000,
        netAmountDueSatang: 5000,
        status: "pending_review",
      }),
    ]);

    try {
      await loginAs(context, { email: adminEmail, name: "E2E Queue Admin", isSuperAdmin: true, status: "active" });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`/admin/${cohort.cohortCode}/payments`);

      const views = page.getByRole("group", { name: "มุมมองรายการชำระเงิน" });
      const pendingView = views.getByRole("link", { name: /รอตรวจสอบ/ });
      const allView = views.getByRole("link", { name: /ดูทั้งหมด/ });
      await expect(pendingView).toHaveAttribute("aria-current", "page");
      await expect(pendingView).toContainText("1");
      await expect(allView).toContainText("3");
      const paymentList = page.getByRole("list", { name: "รายการชำระเงิน" });
      await expect(paymentList.getByRole("listitem")).toHaveCount(1);
      await expect(paymentList).not.toContainText(otherMember.name);

      await page.goto(`/admin/${cohort.cohortCode}/payments?status=not-a-payment-status`);
      await expect(page.getByLabel("สถานะ")).toHaveValue("pending_review");
      await expect(page.getByRole("list", { name: "รายการชำระเงิน" }).getByRole("listitem")).toHaveCount(1);

      await page.goto(`/admin/${cohort.cohortCode}/payments?status=pending_review`);
      await allView.click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/payments\\?status=all$`));
      await expect(paymentList.getByRole("listitem")).toHaveCount(3);
      await expect(paymentList).not.toContainText(otherMember.name);
      await expect(views.getByRole("link", { name: /ดูทั้งหมด/ })).toHaveAttribute("aria-current", "page");
    } finally {
      await PaymentModel.deleteMany({ collectionId: { $in: [collection._id, otherCollection._id] } });
      await CollectionModel.deleteMany({ _id: { $in: [collection._id, otherCollection._id] } });
      await deleteMockUser(adminEmail);
    }
  });

  test("student search keeps its cohort and search filters when moving between pages", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-students-page-${randomUUID()}@ubu.ac.th`;
    const token = randomUUID();
    const search = `E2E Student Page ${token}`;
    const studentIds = Array.from({ length: 21 }, () => randomTestStudentId(cohort.cohortCode));
    await Promise.all(studentIds.map((studentId, index) => createAvailableStudentRecord({
      studentId,
      fullName: `${search} ${String(index).padStart(2, "0")}`,
    })));

    try {
      await loginAs(context, { email: adminEmail, name: "E2E Student Page Admin", isSuperAdmin: true, status: "active" });
      await page.goto(`/admin/system/students?cohort=${cohort.cohortCode}&q=${encodeURIComponent(search)}`);

      const shellHeader = page.locator("[data-admin-shell] > header");
      const mainContent = page.locator("#main-content");
      await expect(shellHeader).toHaveCSS("position", "sticky");
      const [headerBox, contentBox] = await Promise.all([shellHeader.boundingBox(), mainContent.boundingBox()]);
      expect(headerBox).toBeTruthy();
      expect(contentBox).toBeTruthy();
      expect(contentBox!.y).toBeGreaterThanOrEqual(headerBox!.y + headerBox!.height);

      const pagination = page.getByRole("navigation", { name: "การแบ่งหน้า" });
      await expect(pagination.getByRole("status")).toContainText("จาก 21 ระเบียน");
      await expect(await visibleRowCount(page, search)).toBe(20);
      const table = page.locator("table.table-fixed");
      if (await table.isVisible()) {
        const actions = table.locator("tbody tr").filter({ hasText: search }).first().locator("td").last().locator("div.flex");
        expect(await actions.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      }
      await pagination.getByRole("link", { name: "ถัดไป" }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("page")).toBe("2");
      await expect.poll(() => new URL(page.url()).searchParams.get("cohort")).toBe(cohort.cohortCode);
      await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(search);
      await expect(pagination.getByRole("status")).toContainText("หน้า 2 จาก 2");
      await expect(await visibleRowCount(page, search)).toBe(1);
    } finally {
      await Promise.all(studentIds.map((studentId) => deleteStudentRecord(studentId)));
      await deleteMockUser(adminEmail);
    }
  });

  test("payment review paginates after filters and keeps them in the URL", async ({ page, context }) => {
    test.setTimeout(120_000);
    const cohort = await createRandomTestCohort();
    const adminEmail = `e2e-payments-page-${randomUUID()}@ubu.ac.th`;
    const token = randomUUID();
    const search = `E2E Payment Page ${token}`;
    const collectionTitle = `E2E Payment Page ${token} collection`;
    const members = await Promise.all(Array.from({ length: 21 }, async (_, index) => {
      const email = `e2e-payment-page-${token}-${index}@ubu.ac.th`;
      const studentId = randomTestStudentId(cohort.cohortCode);
      const name = `${search} ${String(index).padStart(2, "0")}`;
      const studentRecordId = await createAvailableStudentRecord({ studentId, fullName: name });
      await createActiveLinkedMember({ email, name, studentRecordId });
      await connectE2eDb();
      const user = await UserModel.findOne({ email: email.toLowerCase() }).lean();
      if (!user) throw new Error(`Payment page fixture account was not created: ${email}`);
      return { email, name, studentId, studentRecordId, userId: user._id };
    }));

    try {
      const groupId = new mongoose.Types.ObjectId(cohort.groupId);
      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title: collectionTitle,
        amountPerMemberSatang: 5000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: members.map((member) => ({
          userId: member.userId,
          studentRecordId: new mongoose.Types.ObjectId(member.studentRecordId),
          studentId: member.studentId,
          name: member.name,
        })),
      });
      const insertedPayments = await PaymentModel.insertMany(members.map((member) => ({
        groupId,
        collectionId: collection._id,
        userId: member.userId,
        studentRecordId: new mongoose.Types.ObjectId(member.studentRecordId),
        originalAmountSatang: 5000,
        netAmountDueSatang: 5000,
        status: "unpaid",
      })));
      const memberNameByRecordId = new Map(members.map((member) => [member.studentRecordId, member.name]));
      const expectedNameOrder = insertedPayments
        .map((payment) => ({ id: String(payment._id), name: memberNameByRecordId.get(String(payment.studentRecordId))! }))
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((payment) => payment.name);

      await loginAs(context, { email: adminEmail, name: "E2E Payments Page Admin", isSuperAdmin: true, status: "active" });
      await page.goto(`/admin/${cohort.cohortCode}/payments?status=unpaid&q=${encodeURIComponent(search)}`);

      const pagination = page.getByRole("navigation", { name: "การแบ่งหน้า" });
      await expect(pagination.getByRole("status")).toContainText("จาก 21 รายการ");
      await expect(page.getByLabel("ชื่อ / รหัสนักศึกษา")).toHaveValue(search);
      await expect(await visibleRowCount(page, search)).toBe(20);
      const firstPageNames = await visiblePaymentNames(page, members.map((member) => member.name));
      expect(firstPageNames).toEqual(expectedNameOrder.slice(0, 20));
      await pagination.getByRole("link", { name: "ถัดไป" }).click();
      await expect.poll(() => new URL(page.url()).searchParams.get("page")).toBe("2");
      await expect.poll(() => new URL(page.url()).searchParams.get("status")).toBe("unpaid");
      await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(search);
      await expect(pagination.getByRole("status")).toContainText("หน้า 2 จาก 2");
      await expect(await visibleRowCount(page, search)).toBe(1);
      const secondPageNames = await visiblePaymentNames(page, members.map((member) => member.name));
      expect(secondPageNames).toEqual(expectedNameOrder.slice(20));
    } finally {
      await deleteCollectionsByTitle(collectionTitle);
      await Promise.all(members.map(async (member) => {
        await deleteMockUser(member.email);
        await deleteStudentRecord(member.studentId);
      }));
      await deleteMockUser(adminEmail);
    }
  });
});
