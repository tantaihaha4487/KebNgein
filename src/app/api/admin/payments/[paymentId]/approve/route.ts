import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { computeReviewBalanceDelta } from "@/lib/billing/apply-balance";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { writeAuditLog } from "@/lib/audit/log";
import { notifyCreditAvailable } from "@/lib/notifications/notify-credit-available";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";

type ApproveBody = {
  paidAmountBaht?: number;
  note?: string | null;
  correctedOcr?: {
    amountBaht?: number;
    dateTime?: string;
    referenceId?: string;
  };
};

/** Requirement §17.4: admin approves a pending_review payment. */
export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  let admin;
  try {
    admin = await requireAdmin();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องตรวจสอบ" }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId);
  if (!payment) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องตรวจสอบ" }, { status: 404 });
  }
  if (payment.status !== "pending_review") {
    return NextResponse.json({ error: "รายการนี้ไม่ได้อยู่ในสถานะรอตรวจสอบ" }, { status: 400 });
  }

  const body = (await request.json()) as ApproveBody;
  if (!isValidPositiveAmountBaht(body.paidAmountBaht)) {
    return NextResponse.json({ error: "กรุณากรอกยอดที่จ่ายจริงให้ถูกต้อง" }, { status: 400 });
  }
  const paidAmountSatang = bahtToSatang(body.paidAmountBaht as number);

  if (payment.activeSlipSubmissionId && body.correctedOcr) {
    const corrected = body.correctedOcr;
    await SlipSubmissionModel.findByIdAndUpdate(payment.activeSlipSubmissionId, {
      $set: {
        "adminCorrectedFields.amountSatang": isValidPositiveAmountBaht(corrected.amountBaht)
          ? bahtToSatang(corrected.amountBaht as number)
          : null,
        "adminCorrectedFields.dateTime":
          corrected.dateTime && !Number.isNaN(Date.parse(corrected.dateTime)) ? new Date(corrected.dateTime) : null,
        "adminCorrectedFields.referenceId": corrected.referenceId?.trim() || null,
      },
    });
  }

  const delta = computeReviewBalanceDelta(payment.netAmountDueSatang, paidAmountSatang);

  payment.status = "paid";
  payment.paidAmountSatang = paidAmountSatang;
  payment.reviewedBy = new mongoose.Types.ObjectId(admin.id);
  payment.reviewedAt = new Date();
  payment.adminReviewNote = body.note?.trim() || null;
  await payment.save();

  await syncCollectionCompletion(payment.collectionId, { userId: admin.id, email: admin.email ?? "" });

  if (delta.sourceType) {
    const collection = await CollectionModel.findById(payment.collectionId, { title: 1 }).lean();
    await writeLedgerEntry({
      userId: payment.userId,
      studentRecordId: payment.studentRecordId,
      sourceType: delta.sourceType,
      amountDeltaSatang: delta.amountDeltaSatang,
      collectionId: payment.collectionId,
      paymentId: payment._id,
      reason: `ส่วนต่างจากการตรวจสอบสลิป: ${collection?.title ?? ""}`,
      actorUserId: admin.id,
    });

    // §18.6: an overpayment is the main way credit appears while other payments are still
    // open — let the member know they can spend it instead of transferring again.
    if (delta.sourceType === "overpayment") {
      await notifyCreditAvailable(payment.userId);
    }
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "payment",
    action: "approved",
    entityType: "Payment",
    entityId: payment._id,
    metadata: {
      paidAmountSatang,
      netAmountDueSatang: payment.netAmountDueSatang,
      balanceDeltaSatang: delta.amountDeltaSatang,
    },
  });

  return NextResponse.json({ ok: true });
}
