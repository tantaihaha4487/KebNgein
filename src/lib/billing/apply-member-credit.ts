import mongoose from "mongoose";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { dbConnect } from "@/lib/db/connect";
import { applyCreditBalanceEntry, recoverPendingBalanceEntry } from "@/lib/balance/ledger";
import { computeCreditApplication } from "@/lib/billing/apply-balance";

type CreditResult =
  | { ok: true; creditAppliedSatang: number; netAmountDueSatang: number; balanceAfterSatang: number; fullyCovered: boolean }
  | { ok: false; status: 400 | 403 | 404 | 409; error: string };

/** The authenticated identity selects an owner; live rows and the journal decide what can be spent. */
export async function applyMemberCredit(userId: string, paymentId: string): Promise<CreditResult> {
  await dbConnect();
  await recoverPendingBalanceEntry(userId);
  const payment = await PaymentModel.findById(paymentId).lean();
  if (!payment || String(payment.userId) !== userId) return { ok: false, status: 404, error: "ไม่พบรายการที่ต้องชำระ" };
  if (payment.balanceInitializationPending) return { ok: false, status: 409, error: "กำลังตั้งยอดเรียกเก็บเงิน กรุณารีเฟรชแล้วลองใหม่" };
  if (payment.status === "pending_review") return { ok: false, status: 400, error: "มีสลิปที่รอตรวจสอบอยู่แล้ว กรุณารอผลการตรวจสอบ" };
  if (payment.status !== "unpaid" && payment.status !== "rejected") return { ok: false, status: 400, error: "รายการนี้ชำระเงินแล้ว" };
  const user = await UserModel.findById(userId, { balanceSatang: 1, studentRecordId: 1, status: 1, email: 1 }).lean();
  if (user?.status !== "active") return { ok: false, status: 403, error: "บัญชีของคุณไม่สามารถทำรายการได้" };
  if (!user.studentRecordId) return { ok: false, status: 400, error: "ไม่พบข้อมูลนักศึกษาของคุณ" };
  const application = computeCreditApplication(payment.netAmountDueSatang, user.balanceSatang);
  if (application.creditAppliedSatang <= 0) return { ok: false, status: 400, error: "คุณไม่มีเครดิตคงเหลือสำหรับรายการนี้" };
  const collection = await CollectionModel.findById(payment.collectionId, { title: 1 }).lean();
  const balanceAfterSatang = await applyCreditBalanceEntry({
    userId: user._id, studentRecordId: user.studentRecordId,
    sourceType: "credit_applied", amountDeltaSatang: -application.creditAppliedSatang,
    requireBalanceAtLeastSatang: application.creditAppliedSatang,
    collectionId: payment.collectionId, paymentId: payment._id,
    operationId: new mongoose.Types.ObjectId(), actorUserId: user._id, actorEmail: user.email,
    reason: `ใช้เครดิตกับรายการ "${collection?.title ?? ""}"`,
  }, {
    expectedNetAmountDueSatang: payment.netAmountDueSatang,
    expectedBalanceAppliedSatang: payment.balanceAppliedSatang,
    expectedMutationRevision: payment.mutationRevision ?? 0,
  });
  if (balanceAfterSatang === null) return { ok: false, status: 409, error: "เครดิตหรือรายการเพิ่งเปลี่ยนไปแล้ว กรุณารีเฟรชหน้าแล้วลองใหม่" };
  return { ok: true, creditAppliedSatang: application.creditAppliedSatang,
    netAmountDueSatang: application.newNetAmountDueSatang, balanceAfterSatang, fullyCovered: application.fullyCovered };
}
