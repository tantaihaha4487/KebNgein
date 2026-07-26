import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { approvePayment } from "@/lib/billing/approve-payment";

type BulkApproveBody = { paymentIds?: unknown };

/** Approves only the safe exact-amount, non-duplicate set; every item still uses the single CAS path. */
export async function POST(request: Request) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const body = (await request.json().catch(() => null)) as BulkApproveBody | null;
  if (!body || !Array.isArray(body.paymentIds) || body.paymentIds.length === 0) {
    return NextResponse.json({ error: "กรุณาเลือกรายการที่ต้องการอนุมัติ" }, { status: 400 });
  }

  const paymentIds = [...new Set(body.paymentIds.filter((id): id is string => typeof id === "string"))];
  if (paymentIds.length === 0 || paymentIds.length > 100 || paymentIds.some((id) => !mongoose.isValidObjectId(id))) {
    return NextResponse.json({ error: "รายการที่เลือกไม่ถูกต้อง" }, { status: 400 });
  }

  await dbConnect();
  const payments = await PaymentModel.find({ _id: { $in: paymentIds } }).lean();
  const paymentById = new Map(payments.map((payment) => [String(payment._id), payment]));
  const activeSlipIds = payments
    .map((payment) => payment.activeSlipSubmissionId)
    .filter((id): id is NonNullable<typeof id> => !!id);
  const slips = await SlipSubmissionModel.find(
    { _id: { $in: activeSlipIds } },
    { paymentId: 1, submittedPaidAmountSatang: 1 }
  ).lean();
  const slipByPaymentId = new Map(slips.map((slip) => [String(slip.paymentId), slip]));

  const results = [];
  for (const paymentId of paymentIds) {
    const payment = paymentById.get(paymentId);
    const activeSlip = slipByPaymentId.get(paymentId);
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

    const result = await approvePayment({
      paymentId,
      paidAmountSatang: activeSlip.submittedPaidAmountSatang,
      note: null,
      admin,
    });
    results.push(result.ok ? { paymentId, ok: true } : { paymentId, ok: false, error: result.error });
  }

  return NextResponse.json({ ok: true, results });
}
