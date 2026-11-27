import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { approvePayment } from "@/lib/billing/approve-payment";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const bulkApproveBody = z.object({
  paymentIds: z.array(objectId).min(1).max(100),
  slipSubmissionIds: z.record(objectId, objectId),
});

/** Approves only the safe exact-amount, non-duplicate set; every item still uses the single CAS path. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    admin = context.user;
    groupId = context.groupId;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const rateLimited = await enforceRateLimit("adminMutation", admin.id);
  if (rateLimited) return rateLimited;

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const parsed = bulkApproveBody.safeParse(bodyRead.value);
  if (!parsed.success) {
    return NextResponse.json({ error: "กรุณาเลือกรายการที่ต้องการอนุมัติ" }, { status: 400 });
  }
  const body = parsed.data;
  const paymentIds = [...new Set(body.paymentIds)];
  if (paymentIds.length === 0 || paymentIds.length > 100 || paymentIds.some((id) => !mongoose.isValidObjectId(id))) {
    return NextResponse.json({ error: "รายการที่เลือกไม่ถูกต้อง" }, { status: 400 });
  }

  await dbConnect();
  const payments = await PaymentModel.find({ _id: { $in: paymentIds }, groupId }).lean();
  const collections = await CollectionModel.find(
    { _id: { $in: payments.map((payment) => payment.collectionId) }, groupId },
    { status: 1 }
  ).lean();
  const collectionStatusById = new Map(collections.map((collection) => [String(collection._id), collection.status]));
  const cancelledPayment = payments.find((payment) => collectionStatusById.get(String(payment.collectionId)) === "cancelled");
  if (cancelledPayment) {
    return NextResponse.json(
      { error: "มีรายการที่เลือกถูกยกเลิกแล้ว กรุณานำออกจากรายการก่อนอนุมัติ", paymentId: String(cancelledPayment._id) },
      { status: 409 }
    );
  }
  const paymentById = new Map(payments.map((payment) => [String(payment._id), payment]));
  const activeSlipIds = payments
    .map((payment) => payment.activeSlipSubmissionId)
    .filter((id): id is NonNullable<typeof id> => !!id);
  const slips = await SlipSubmissionModel.find(
    { _id: { $in: activeSlipIds }, groupId },
    { paymentId: 1, submittedPaidAmountSatang: 1 }
  ).lean();
  const slipByPaymentId = new Map(slips.map((slip) => [String(slip.paymentId), slip]));

  const results = [];
  for (const paymentId of paymentIds) {
    const payment = paymentById.get(paymentId);
    const activeSlip = slipByPaymentId.get(paymentId);
    const expectedSlipSubmissionId = body.slipSubmissionIds[paymentId];
    if (!expectedSlipSubmissionId || String(payment?.activeSlipSubmissionId) !== expectedSlipSubmissionId) {
      results.push({ paymentId, ok: false, error: "สลิปเปลี่ยนไปแล้ว กรุณารีเฟรชแล้วตรวจสอบอีกครั้ง" });
      continue;
    }
    if (!payment) {
      results.push({ paymentId, ok: false, error: "ไม่พบรายการที่ต้องตรวจสอบ" });
      continue;
    }
    if (payment.status !== "pending_review") {
      results.push({ paymentId, ok: false, error: "รายการนี้ไม่ได้อยู่ในสถานะรอตรวจสอบ" });
      continue;
    }
    if (!activeSlip) {
      results.push({ paymentId, ok: false, error: "ไม่พบสลิปที่ใช้งานอยู่ กรุณาตรวจสอบรายการนี้ด้วยตนเอง" });
      continue;
    }
    if (
      activeSlip.submittedPaidAmountSatang !== payment.netAmountDueSatang ||
      payment.duplicateWarning?.imageHash ||
      payment.duplicateWarning?.referenceId
    ) {
      results.push({
        paymentId,
        ok: false,
        error: "ยอดไม่ตรงหรือสงสัยว่าสลิปซ้ำ กรุณาตรวจสอบรายการนี้ด้วยตนเอง",
      });
      continue;
    }

    const lock = await acquireCollectionMutationLock({ collectionId: payment.collectionId, groupId, mode: "payment" });
    if (!lock.ok) {
      results.push({ paymentId, ok: false, error: lock.error });
      continue;
    }
    try {
      if (!await renewCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token })) {
        results.push({ paymentId, ok: false, error: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า" });
        continue;
      }
      const result = await approvePayment({
        paymentId,
        groupId,
        expectedSlipSubmissionId,
        requireExactAmount: true,
        paidAmountSatang: activeSlip.submittedPaidAmountSatang,
        note: null,
        admin,
      });
      results.push(result.ok ? { paymentId, ok: true } : { paymentId, ok: false, error: result.error });
    } finally {
      await releaseCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token });
    }
  }

  return NextResponse.json({ ok: true, results });
}
