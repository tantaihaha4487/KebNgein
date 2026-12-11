import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { expect, test } from "@playwright/test";
import { CollectionModel, PaymentModel, UserModel, AppSettingsModel, APP_SETTINGS_ID } from "@/lib/db/models";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { createAvailableStudentRecord, deleteStudentRecord } from "./helpers/student-record";
import { loginAs } from "./helpers/login";

registerTestCohortReservationCleanup();

type SupportContactSnapshot = {
  exists: boolean;
  supportContact: string;
};

async function snapshotSupportContact(): Promise<SupportContactSnapshot> {
  await connectE2eDb();
  const settings = await AppSettingsModel.findById(APP_SETTINGS_ID, { supportContact: 1 }).lean();
  return {
    exists: Boolean(settings),
    supportContact: settings?.supportContact ?? "",
  };
}

async function restoreSupportContact(snapshot: SupportContactSnapshot): Promise<void> {
  await connectE2eDb();
  if (!snapshot.exists) {
    await AppSettingsModel.deleteOne({ _id: APP_SETTINGS_ID });
    return;
  }
  await AppSettingsModel.updateOne(
    { _id: APP_SETTINGS_ID },
    { $set: { supportContact: snapshot.supportContact } },
    { upsert: true },
  );
}

test.describe("QA: remaining onboarding and member disclosures", () => {
  test("a pending Super admin refresh follows the admin landing branch", async ({ page, context }) => {
    const email = `e2e-qa-pending-admin-refresh-${randomUUID()}@ubu.ac.th`;
    const userId = await loginAs(context, {
      email,
      name: "E2E Pending Super Admin",
      status: "pending",
      isSuperAdmin: true,
      cohortCode: "65",
    });

    try {
      await page.goto("/onboarding/pending", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "รอแอดมินตรวจสอบ", level: 1 })).toBeVisible();

      await connectE2eDb();
      await UserModel.updateOne(
        { _id: userId, isMockUser: true },
        { $set: { status: "active" } },
      );

      const refreshButton = page.getByRole("button", { name: "ตรวจสอบสถานะอีกครั้ง" });
      await refreshButton.click();
      await expect(page).toHaveURL(/\/admin$/);
      await expect(page.getByRole("heading", { name: "ภาพรวมทุกรุ่น", level: 1 })).toBeVisible();
    } finally {
      await deleteMockUser(email);
    }
  });

  test("the payment replacement disclosure can be collapsed with the keyboard", async ({ page, context }) => {
    test.setTimeout(90_000);

    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const email = `e2e-qa-payment-disclosure-${randomUUID()}@ubu.ac.th`;
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: "E2E Payment Disclosure Member",
    });
    const collectionTitle = `E2E QA payment disclosure ${randomUUID()}`;
    let collectionId: mongoose.Types.ObjectId | null = null;
    let paymentId: mongoose.Types.ObjectId | null = null;

    try {
      await createActiveLinkedMember({
        email,
        name: "E2E Payment Disclosure Member",
        studentRecordId,
      });
      await connectE2eDb();
      const member = await UserModel.findOne({ email: email.toLowerCase(), isMockUser: true }).lean();
      if (!member?.groupId || !member.studentRecordId) throw new Error("Payment disclosure member was not linked");

      const groupId = new mongoose.Types.ObjectId(String(member.groupId));
      const recordId = new mongoose.Types.ObjectId(String(member.studentRecordId));
      const collection = await CollectionModel.create({
        groupId,
        type: "urgent",
        title: collectionTitle,
        amountPerMemberSatang: 10_000,
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        status: "active",
        memberSnapshot: [{
          userId: member._id,
          studentRecordId: recordId,
          studentId,
          name: "E2E Payment Disclosure Member",
        }],
      });
      collectionId = collection._id;
      const payment = await PaymentModel.create({
        groupId,
        collectionId,
        userId: member._id,
        studentRecordId: recordId,
        originalAmountSatang: 10_000,
        netAmountDueSatang: 10_000,
        status: "pending_review",
      });
      paymentId = payment._id;

      await loginAs(context, {
        email,
        name: "E2E Payment Disclosure Member",
        status: "active",
        studentRecordId,
        cohortCode: cohort.cohortCode,
      });
      await page.goto(`/payments/${paymentId}`, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: collectionTitle, level: 1 })).toBeVisible();

      const disclosure = page.locator("details").filter({ hasText: "ส่งสลิปใหม่" }).first();
      const summary = disclosure.locator(":scope > summary");
      await expect(disclosure).not.toHaveAttribute("open", "");
      await summary.focus();
      await expect(summary).toBeFocused();

      await page.keyboard.press("Enter");
      await expect(disclosure).toHaveAttribute("open", "");
      await expect(disclosure.getByText("สลิปใหม่จะแทนที่สลิปเดิม", { exact: true })).toBeVisible();

      await page.keyboard.press("Enter");
      await expect(disclosure).not.toHaveAttribute("open", "");
      await expect(disclosure.getByText("สลิปใหม่จะแทนที่สลิปเดิม", { exact: true })).toBeHidden();
    } finally {
      await connectE2eDb();
      if (paymentId) await PaymentModel.deleteOne({ _id: paymentId });
      if (collectionId) await CollectionModel.deleteOne({ _id: collectionId });
      await deleteMockUser(email);
      await deleteStudentRecord(studentId);
    }
  });

  // AppSettings is a system-wide singleton. Run this mutation once on desktop so
  // the desktop and mobile projects cannot race while this file exercises it.
  test("the cohort-closed support action opens its configured external target", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "singleton AppSettings contact fixture — run once");

    const email = `e2e-qa-cohort-closed-support-${randomUUID()}@ubu.ac.th`;
    const contactUrl = `https://support.example.invalid/cohort-closed-${randomUUID()}`;
    const original = await snapshotSupportContact();

    try {
      await connectE2eDb();
      await AppSettingsModel.updateOne(
        { _id: APP_SETTINGS_ID },
        { $set: { supportContact: contactUrl } },
        { upsert: true },
      );
      await loginAs(context, {
        email,
        name: "E2E Cohort Closed Support",
        status: "onboarding",
        cohortCode: "65",
      });
      await page.goto("/onboarding/cohort-closed", { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "รุ่นนี้ปิดการใช้งานแล้ว", level: 1 })).toBeVisible();

      const contactLink = page.getByRole("link", { name: /ติดต่อแอดมิน/ });
      await expect(contactLink).toHaveAttribute("href", contactUrl);
      await context.route("https://support.example.invalid/**", (route) =>
        route.fulfill({
          status: 200,
          contentType: "text/html",
          body: "<!doctype html><title>Mock support</title><main>Mock support page</main>",
        }),
      );
      try {
        await contactLink.focus();
        await expect(contactLink).toBeFocused();
        const popupPromise = page.waitForEvent("popup");
        await page.keyboard.press("Enter");
        const popup = await popupPromise;
        await expect.poll(() => popup.url()).toBe(contactUrl);
        await expect(popup.getByRole("main")).toHaveText("Mock support page");
        await popup.close();
      } finally {
        await context.unroute("https://support.example.invalid/**");
      }
    } finally {
      try {
        await restoreSupportContact(original);
      } finally {
        await deleteMockUser(email);
      }
    }
  });
});
