import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { test, expect } from "@playwright/test";
import { loginAs } from "./helpers/login";
import {
  connectE2eDb,
  createRandomTestCohort,
  randomTestStudentId,
  registerTestCohortReservationCleanup,
} from "./helpers/db";
import { createAvailableStudentRecord } from "./helpers/student-record";
import { createActiveLinkedMember, deleteMockUser } from "./helpers/billing";
import { AuditLogModel, MemberBalanceLedgerModel, UserModel } from "@/lib/db/models";

registerTestCohortReservationCleanup();

test.describe("QA cohort-admin member balance controls", () => {
  test("adjust balance validates input, persists an audited ledger entry, and recompute repairs the cache", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);

    const cohort = await createRandomTestCohort();
    const studentId = randomTestStudentId(cohort.cohortCode);
    const memberEmail = `e2e-qa-balance-member-${randomUUID()}@ubu.ac.th`;
    const adminEmail = `e2e-qa-balance-admin-${randomUUID()}@ubu.ac.th`;
    const memberName = "สมาชิกทดสอบปรับยอด";
    const adjustmentReason = "ปรับยอดจากการตรวจสอบรายการโอน";
    const studentRecordId = await createAvailableStudentRecord({
      studentId,
      fullName: memberName,
      rosterEmail: memberEmail,
    });

    await createActiveLinkedMember({
      email: memberEmail,
      name: memberName,
      studentRecordId,
    });
    await connectE2eDb();
    const member = await UserModel.findOne({ email: memberEmail.toLowerCase() }).lean();
    if (!member?.groupId || !member.studentRecordId) throw new Error("Balance fixture member was not linked");

    const groupId = new mongoose.Types.ObjectId(String(member.groupId));
    const memberId = String(member._id);
    const memberUrl = `/admin/${cohort.cohortCode}/members/${memberId}`;

    try {
      const adminId = await loginAs(context, {
        email: adminEmail,
        name: "E2E QA Balance Admin",
        isGroupAdmin: true,
        cohortCode: cohort.cohortCode,
        status: "active",
      });

      await page.goto(memberUrl, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: memberName, level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { name: "ไม่มีเครดิตหรือยอดค้าง", exact: true })).toBeVisible();

      // Zero is a server-invalid amount even though it satisfies the browser's required field.
      await page.getByRole("button", { name: "ปรับยอดคงเหลือ" }).click();
      let adjustDialog = page.getByRole("dialog");
      await expect(adjustDialog.getByRole("heading", { name: `ปรับยอดคงเหลือของ ${memberName}` })).toBeVisible();
      await expect(adjustDialog.getByLabel("จำนวนเงิน (฿)")).toHaveAttribute("required", "");
      await expect(adjustDialog.getByLabel("เหตุผล")).toHaveAttribute("required", "");
      await adjustDialog.getByLabel("จำนวนเงิน (฿)").fill("0");
      await adjustDialog.getByLabel("เหตุผล").fill("ทดสอบจำนวนเงินไม่ถูกต้อง");
      await adjustDialog.getByRole("button", { name: "ยืนยันปรับยอด" }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/members/${memberId}\\?error=invalid-amount$`));
      await expect(
        page.getByRole("alert").filter({ hasText: "กรุณากรอกจำนวนเงินที่ไม่เป็นศูนย์" }),
      ).toContainText("กรุณากรอกจำนวนเงินที่ไม่เป็นศูนย์");

      // Whitespace passes native required validation but must still be rejected after trimming.
      await page.getByRole("button", { name: "ปรับยอดคงเหลือ" }).click();
      adjustDialog = page.getByRole("dialog");
      await adjustDialog.getByLabel("จำนวนเงิน (฿)").fill("10");
      await adjustDialog.getByLabel("เหตุผล").fill("   ");
      const reasonRequiredUrl = new URL(memberUrl, page.url());
      reasonRequiredUrl.searchParams.set("error", "reason-required");
      await Promise.all([
        page.waitForURL(reasonRequiredUrl.toString(), { waitUntil: "load" }),
        adjustDialog.getByRole("button", { name: "ยืนยันปรับยอด" }).click(),
      ]);
      await expect(page.getByRole("alert").filter({ hasText: "กรุณาระบุเหตุผล" })).toBeVisible();

      const invalidUser = await UserModel.findById(member._id).lean();
      expect(invalidUser?.balanceSatang).toBe(0);
      expect(await MemberBalanceLedgerModel.countDocuments({ userId: member._id })).toBe(0);
      expect(await AuditLogModel.countDocuments({ groupId, entityId: member._id })).toBe(0);

      // A valid adjustment must round-trip through the real form and be visible after a fresh render.
      await page.getByRole("button", { name: "ปรับยอดคงเหลือ" }).click();
      adjustDialog = page.getByRole("dialog");
      await adjustDialog.getByLabel("จำนวนเงิน (฿)").fill("25.50");
      await adjustDialog.getByLabel("เหตุผล").fill(adjustmentReason);
      await Promise.all([
        page.waitForNavigation({ waitUntil: "commit" }),
        adjustDialog.getByRole("button", { name: "ยืนยันปรับยอด" }).click(),
      ]);
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/members/${memberId}$`));
      await expect(page.getByRole("heading", { name: "เครดิตคงเหลือ 25.50 บาท", exact: true })).toBeVisible();

      const adjustedUser = await UserModel.findById(member._id).lean();
      expect(adjustedUser).toMatchObject({
        groupId,
        studentRecordId: member.studentRecordId,
        balanceSatang: 2_550,
      });
      const adjustedLedger = await MemberBalanceLedgerModel.find({ userId: member._id }).sort({ createdAt: 1 }).lean();
      expect(adjustedLedger).toHaveLength(1);
      expect(adjustedLedger[0]).toMatchObject({
        groupId,
        userId: member._id,
        studentRecordId: member.studentRecordId,
        sourceType: "admin_adjustment",
        amountDeltaSatang: 2_550,
        balanceAfterSatang: 2_550,
        reason: adjustmentReason,
        actorUserId: new mongoose.Types.ObjectId(adminId),
      });
      const adjustmentAudit = await AuditLogModel.findOne({
        groupId,
        entityType: "User",
        entityId: member._id,
        action: "admin_adjustment",
      }).lean();
      expect(adjustmentAudit).toMatchObject({
        actorUserId: new mongoose.Types.ObjectId(adminId),
        actorEmail: adminEmail.toLowerCase(),
        category: "balance",
        metadata: {
          amountDeltaSatang: 2_550,
          balanceAfterSatang: 2_550,
          reason: adjustmentReason,
          targetEmail: memberEmail.toLowerCase(),
        },
      });

      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "เครดิตคงเหลือ 25.50 บาท", exact: true })).toBeVisible();
      if ((page.viewportSize()?.width ?? 1280) >= 1024) {
        await expect(page.getByRole("cell", { name: adjustmentReason, exact: true })).toBeVisible();
      } else {
        const balanceRow = page.locator('[data-slot="row-card"]').filter({ hasText: adjustmentReason });
        await expect(balanceRow.locator("dl dd").getByText(adjustmentReason, { exact: true })).toBeVisible();
      }

      // Deliberately drift only the cache, then use the confirmation dialog to recompute from the ledger.
      await UserModel.updateOne({ _id: member._id }, { $set: { balanceSatang: 99_900 } });
      await page.reload({ waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "เครดิตคงเหลือ 999.00 บาท", exact: true })).toBeVisible();

      await page.getByRole("button", { name: "คำนวณยอดใหม่" }).click();
      const recomputeDialog = page.getByRole("alertdialog");
      await expect(recomputeDialog.getByRole("heading", { name: `คำนวณยอดของ ${memberName} ใหม่?` })).toBeVisible();
      await expect(recomputeDialog).toContainText("คำนวณจากประวัติยอดคงเหลือทั้งหมด");
      await recomputeDialog.getByRole("button", { name: "ยกเลิก" }).click();
      await expect(recomputeDialog).toBeHidden();
      expect((await UserModel.findById(member._id).lean())?.balanceSatang).toBe(99_900);

      await page.getByRole("button", { name: "คำนวณยอดใหม่" }).click();
      const confirmRecomputeDialog = page.getByRole("alertdialog");
      await Promise.all([
        page.waitForNavigation({ waitUntil: "commit" }),
        confirmRecomputeDialog.getByRole("button", { name: "ยืนยันคำนวณใหม่" }).click(),
      ]);
      await expect(page).toHaveURL(new RegExp(`/admin/${cohort.cohortCode}/members/${memberId}\\?success=balance-recomputed$`));
      await expect(page.getByRole("status")).toContainText("คำนวณยอดคงเหลือจากประวัติแล้ว");
      await expect(page.getByRole("heading", { name: "เครดิตคงเหลือ 25.50 บาท", exact: true })).toBeVisible();

      const recomputedUser = await UserModel.findById(member._id).lean();
      expect(recomputedUser?.balanceSatang).toBe(2_550);
      expect(await MemberBalanceLedgerModel.countDocuments({ userId: member._id })).toBe(1);
      const recomputeAudit = await AuditLogModel.findOne({
        groupId,
        entityType: "User",
        entityId: member._id,
        action: "balance_recomputed",
      }).lean();
      expect(recomputeAudit).toMatchObject({
        actorUserId: new mongoose.Types.ObjectId(adminId),
        actorEmail: adminEmail.toLowerCase(),
        category: "balance",
        metadata: { fromSatang: 99_900, toSatang: 2_550 },
      });

      await page.goto(memberUrl, { waitUntil: "commit" });
      await expect(page.getByRole("heading", { name: "เครดิตคงเหลือ 25.50 บาท", exact: true })).toBeVisible();
      await expect(page.getByText("คำนวณยอดคงเหลือจากประวัติแล้ว", { exact: true })).toHaveCount(0);
    } finally {
      await connectE2eDb();
      await MemberBalanceLedgerModel.deleteMany({ groupId });
      await AuditLogModel.deleteMany({ groupId });
      await deleteMockUser(memberEmail);
      await deleteMockUser(adminEmail);
      await UserModel.deleteMany({ email: { $in: [memberEmail.toLowerCase(), adminEmail.toLowerCase()] } });
    }
  });
});
