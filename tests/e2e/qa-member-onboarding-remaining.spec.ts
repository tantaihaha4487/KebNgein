import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";
import { AppSettingsModel, APP_SETTINGS_ID, CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
import { connectE2eDb, createRandomTestCohort, registerTestCohortReservationCleanup, randomTestStudentId } from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

type DashboardPaymentFixture = {
  title: string;
  status: PaymentStatus;
  collectionStatus: CollectionStatus;
  dueDate: Date;
  paidAmountSatang?: number;
  balanceAppliedSatang?: number;
  rejectionReason?: string;
};

async function createDashboardPayment(input: {
  groupId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  studentRecordId: mongoose.Types.ObjectId;
  studentId: string;
  fixture: DashboardPaymentFixture;
}) {
  const collection = await CollectionModel.create({
    groupId: input.groupId,
    type: "urgent",
    title: input.fixture.title,
    amountPerMemberSatang: 10_000,
    dueDate: input.fixture.dueDate,
    status: input.fixture.collectionStatus,
    memberSnapshot: [{
      userId: input.userId,
      studentRecordId: input.studentRecordId,
      studentId: input.studentId,
      name: "QA dashboard member",
    }],
  });
  const payment = await PaymentModel.create({
    groupId: input.groupId,
    collectionId: collection._id,
    userId: input.userId,
    studentRecordId: input.studentRecordId,
    originalAmountSatang: 10_000,
    netAmountDueSatang: 10_000,
    paidAmountSatang: input.fixture.paidAmountSatang ?? 0,
    balanceAppliedSatang: input.fixture.balanceAppliedSatang ?? 0,
    status: input.fixture.status,
    rejectionReason: input.fixture.rejectionReason ?? null,
  });
  return { collectionId: collection._id, paymentId: payment._id };
}

test.describe("QA: remaining member and onboarding interactions", () => {
  test("onboarding states expose a keyboard-operable sign-out that returns to the landing page", async ({ page, context }) => {
    const cases = [
      { status: "onboarding" as const, path: "/onboarding" },
      { status: "pending" as const, path: "/onboarding/pending" },
      { status: "rejected" as const, path: "/onboarding/rejected" },
    ];

    for (const onboardingCase of cases) {
      const email = `e2e-qa-onboarding-signout-${onboardingCase.status}-${randomUUID()}@ubu.ac.th`;
      try {
        await loginAs(context, {
          email,
          name: `QA ${onboardingCase.status} sign-out`,
          status: onboardingCase.status,
        });
        await page.goto(onboardingCase.path, { waitUntil: "commit" });

        const signOutButton = page.getByRole("button", { name: "ออกจากระบบ" });
        await expect(signOutButton).toBeVisible();
        await signOutButton.focus();
        await expect(signOutButton).toBeFocused();
        await page.keyboard.press("Enter");

        await expect(page).toHaveURL(/\/$/);
        await expect(page.getByRole("heading", { name: "KebNgein เก็บเงิน", level: 1 })).toBeVisible();
        await expect(page.getByRole("button", { name: "เข้าสู่ระบบด้วย Google" })).toBeVisible();
      } finally {
        await deleteMockUser(email);
      }
    }
  });

  test("dashboard renders payment status permutations and keyboard-operable history disclosures", async ({ page, context }) => {
    test.setTimeout(90_000);

    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const email = `e2e-qa-member-dashboard-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: "QA dashboard member",
    });
    const paymentFixtures: DashboardPaymentFixture[] = [
      {
        title: `QA dashboard unpaid ${randomUUID()}`,
        status: "unpaid",
        collectionStatus: "active",
        dueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      },
      {
        title: `QA dashboard pending ${randomUUID()}`,
        status: "pending_review",
        collectionStatus: "active",
        dueDate: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000),
      },
      {
        title: `QA dashboard rejected ${randomUUID()}`,
        status: "rejected",
        collectionStatus: "active",
        dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        rejectionReason: "หลักฐานการโอนไม่ชัดเจน",
      },
      {
        title: `QA dashboard overdue ${randomUUID()}`,
        status: "unpaid",
        collectionStatus: "active",
        dueDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      },
      ...Array.from({ length: 4 }, (_, index): DashboardPaymentFixture => ({
        title: `QA dashboard paid ${index + 1} ${randomUUID()}`,
        status: "paid",
        collectionStatus: "completed",
        dueDate: new Date(Date.now() - (index + 3) * 24 * 60 * 60 * 1000),
        paidAmountSatang: 10_000,
      })),
      {
        title: `QA dashboard paid by credit ${randomUUID()}`,
        status: "paid_by_credit",
        collectionStatus: "completed",
        dueDate: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
        balanceAppliedSatang: 10_000,
      },
      {
        title: `QA dashboard cancelled ${randomUUID()}`,
        status: "unpaid",
        collectionStatus: "cancelled",
        dueDate: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000),
      },
    ];
    const collectionIds: mongoose.Types.ObjectId[] = [];
    const paymentIds: mongoose.Types.ObjectId[] = [];
    let memberId: mongoose.Types.ObjectId | null = null;

    try {
      await createActiveLinkedMember({
        email,
        name: "QA dashboard member",
        studentRecordId,
      });
      await connectE2eDb();
      const member = await UserModel.findOne({ email: email.toLowerCase(), isMockUser: true }).lean();
      if (!member?.groupId || !member.studentRecordId) throw new Error("Dashboard fixture member was not linked");

      memberId = member._id;
      const groupId = new mongoose.Types.ObjectId(String(member.groupId));
      const recordId = new mongoose.Types.ObjectId(String(member.studentRecordId));
      await UserModel.updateOne({ _id: member._id }, { $set: { balanceSatang: 3_000 } });
      await MemberBalanceLedgerModel.create([
        {
          groupId,
          userId: member._id,
          studentRecordId: recordId,
          sourceType: "admin_adjustment",
          amountDeltaSatang: 5_000,
          balanceAfterSatang: 5_000,
          reason: "QA dashboard credit",
        },
        {
          groupId,
          userId: member._id,
          studentRecordId: recordId,
          sourceType: "underpayment",
          amountDeltaSatang: -2_000,
          balanceAfterSatang: 3_000,
          reason: "QA dashboard debt",
        },
      ]);

      for (const fixture of paymentFixtures) {
        const ids = await createDashboardPayment({
          groupId,
          userId: member._id,
          studentRecordId: recordId,
          studentId,
          fixture,
        });
        collectionIds.push(ids.collectionId);
        paymentIds.push(ids.paymentId);
      }

      await loginAs(context, {
        email,
        name: "QA dashboard member",
        status: "active",
        studentRecordId,
        cohortCode: cohort.cohortCode,
      });
      await page.goto("/dashboard", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();

      await expect(page.getByText("ยังไม่จ่าย", { exact: true })).toHaveCount(1);
      await expect(page.getByText("รอตรวจสอบ", { exact: true })).toHaveCount(1);
      await expect(page.getByText("สลิปไม่ผ่าน", { exact: true })).toHaveCount(1);
      await expect(page.getByText("เกินกำหนด", { exact: true })).toHaveCount(1);
      await expect(page.getByText("จ่ายแล้ว", { exact: true })).toHaveCount(4);
      await expect(page.getByText("จ่ายด้วยเครดิต", { exact: true })).toHaveCount(1);
      await expect(page.getByText("ยกเลิกแล้ว", { exact: true })).toHaveCount(1);

      const paidHistoryDetails = page.locator("details").filter({ hasText: "ดูทั้งหมด" });
      await expect(paidHistoryDetails).toHaveCount(1);
      const paidHistorySummary = paidHistoryDetails.locator("summary");
      await paidHistorySummary.focus();
      await expect(paidHistorySummary).toBeFocused();
      await page.keyboard.press("Enter");
      await expect.poll(() => paidHistoryDetails.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(true);
      await expect(page.getByRole("link").filter({ hasText: paymentFixtures[7].title })).toBeVisible();
      await expect(page.getByRole("link").filter({ hasText: paymentFixtures[8].title })).toBeVisible();
      await page.keyboard.press("Enter");
      await expect.poll(() => paidHistoryDetails.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false);
      await expect(page.getByRole("link").filter({ hasText: paymentFixtures[7].title })).toBeHidden();
      await expect(page.getByRole("link").filter({ hasText: paymentFixtures[8].title })).toBeHidden();

      const balanceHistoryDetails = page.locator('details[data-balance-history]');
      const balanceHistorySummary = balanceHistoryDetails.locator("summary");
      await balanceHistorySummary.focus();
      await expect(balanceHistorySummary).toBeFocused();
      await page.keyboard.press("Space");
      await expect.poll(() => balanceHistoryDetails.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(true);
      await expect(balanceHistoryDetails).toContainText("แอดมินปรับยอด");
      await expect(balanceHistoryDetails).toContainText("จ่ายขาด");
      await page.keyboard.press("Space");
      await expect.poll(() => balanceHistoryDetails.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false);
      await expect(balanceHistoryDetails.getByText("แอดมินปรับยอด", { exact: true })).toBeHidden();
      await expect(balanceHistoryDetails.getByText("จ่ายขาด", { exact: true })).toBeHidden();

      const cancelledDetails = page.locator('details[data-cancelled-collections]');
      await expect(cancelledDetails).toHaveCount(1);
      await cancelledDetails.locator("summary").click();
      await expect(cancelledDetails).toHaveAttribute("open", "");
      await expect(page.getByText("รายการนี้ถูกยกเลิกแล้ว", { exact: true })).toBeVisible();
      await cancelledDetails.locator("summary").click();
      await expect.poll(() => cancelledDetails.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(false);
      await expect(cancelledDetails.getByText("รายการนี้ถูกยกเลิกแล้ว", { exact: true })).toBeHidden();

      const openDashboardPaymentAndReturn = async (fixtureIndex: number, expectedStatus: string) => {
        const fixture = paymentFixtures[fixtureIndex];
        await page.getByRole("link").filter({ hasText: fixture.title }).click();
        await expect.poll(() => new URL(page.url()).pathname).toBe(`/payments/${paymentIds[fixtureIndex]}`);
        // The dashboard link opens the payment sheet; reload for the full detail page.
        await page.reload();
        await expect(page.getByRole("heading", { name: fixture.title, level: 1 })).toBeVisible();
        await expect(page.getByText("ยอดค้าง", { exact: true })).toBeVisible();
        await expect(page.getByText(expectedStatus, { exact: true })).toBeVisible();

        await page.goto("/dashboard", { waitUntil: "commit" });
        await expect(page.getByRole("heading", { name: "รายการของฉัน", level: 1 })).toBeVisible();
      };

      await openDashboardPaymentAndReturn(0, "ยังไม่จ่าย");
      await openDashboardPaymentAndReturn(1, "รอตรวจสอบ");
      await openDashboardPaymentAndReturn(2, "สลิปไม่ผ่าน");
      await openDashboardPaymentAndReturn(3, "เกินกำหนด");
      await openDashboardPaymentAndReturn(4, "จ่ายแล้ว");

      await paidHistorySummary.click();
      await expect.poll(() => paidHistoryDetails.evaluate((element) => (element as HTMLDetailsElement).open)).toBe(true);
      await openDashboardPaymentAndReturn(8, "จ่ายด้วยเครดิต");

      const cancelledFixture = paymentFixtures.find((fixture) => fixture.collectionStatus === "cancelled");
      if (!cancelledFixture) throw new Error("Cancelled dashboard fixture is missing");
      await cancelledDetails.locator("summary").click();
      await expect(cancelledDetails).toHaveAttribute("open", "");
      await page.getByRole("link").filter({ hasText: cancelledFixture.title }).click();
      await expect(page).toHaveURL(new RegExp(`/payments/${paymentIds[paymentFixtures.indexOf(cancelledFixture)]}$`));
      await page.reload();
      await expect(page.getByRole("heading", { name: cancelledFixture.title, level: 1 })).toBeVisible();
      await expect(
        page.getByRole("status").getByText("รายการนี้ถูกยกเลิก จ่ายหรือส่งสลิปไม่ได้แล้ว", { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /ใช้เครดิต|ส่งสลิป|ยืนยัน/ })).toHaveCount(0);
    } finally {
      await connectE2eDb();
      if (memberId) await MemberBalanceLedgerModel.deleteMany({ userId: memberId });
      if (paymentIds.length > 0) await PaymentModel.deleteMany({ _id: { $in: paymentIds } });
      if (collectionIds.length > 0) await CollectionModel.deleteMany({ _id: { $in: collectionIds } });
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });

  test("cohort-closed onboarding exposes a keyboard-focusable external admin contact", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings contact fixture — run once");

    const email = `e2e-qa-cohort-closed-contact-${randomUUID()}@ubu.ac.th`;
    const contactUrl = `https://line.me/ti/g2/kebngein-${randomUUID()}`;
    await connectE2eDb();
    const before = await AppSettingsModel.findById(APP_SETTINGS_ID, { supportContact: 1 }).lean();
    await AppSettingsModel.updateOne(
      { _id: APP_SETTINGS_ID },
      { $set: { supportContact: contactUrl } },
      { upsert: true },
    );

    try {
      await loginAs(context, {
        email,
        name: "QA cohort closed contact",
        status: "onboarding",
      });
      await page.goto("/onboarding/cohort-closed", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "รุ่นนี้ปิดการใช้งานแล้ว", level: 1 })).toBeVisible();

      const contactLink = page.getByRole("link", { name: /ติดต่อแอดมิน/ });
      await expect(contactLink).toHaveAttribute("href", contactUrl);
      await expect(contactLink).toHaveAttribute("target", "_blank");
      await expect(contactLink).toHaveAttribute("rel", /noopener/);
      await contactLink.focus();
      await expect(contactLink).toBeFocused();
      await expect(page.getByText(contactUrl, { exact: true })).toBeVisible();
    } finally {
      if (before) {
        await AppSettingsModel.updateOne({ _id: APP_SETTINGS_ID }, { $set: { supportContact: before.supportContact ?? "" } });
      } else {
        await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
      }
      await deleteMockUser(email);
    }
  });
});
