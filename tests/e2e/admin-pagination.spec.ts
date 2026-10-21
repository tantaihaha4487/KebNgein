import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect, type Page } from "@playwright/test";
import { loginAs } from "./helpers/login";
import { connectE2eDb, createRandomTestCohort, randomTestStudentId } from "./helpers/db";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteCollectionsByTitle, deleteMockUser } from "./helpers/billing";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";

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
