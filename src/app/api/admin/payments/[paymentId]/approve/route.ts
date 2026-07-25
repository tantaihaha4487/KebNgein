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

  /*
    The status check above is a friendly error, not the guard — between it and the write, another
    admin (or the same one double-clicking) can approve the same payment. Both would have seen
    pending_review, both would have saved, and both would have written a ledger entry, handing the
    member twice the overpayment credit. The same window let an approve and a reject both
    "succeed", leaving the ledger credit from one and the rejection email from the other.

    With no transactions available, the transition itself has to be the guard: only one request can
    move the row out of pending_review, and every side effect below hangs off that winner.
  */
  const approved = await PaymentModel.findOneAndUpdate(
    { _id: payment._id, status: "pending_review" },
    {
      $set: {
        status: "paid",
        paidAmountSatang,
        reviewedBy: new mongoose.Types.ObjectId(admin.id),
        reviewedAt: new Date(),
        adminReviewNote: body.note?.trim() || null,
      },
    },
    { returnDocument: "after" }
  );

  if (!approved) {
    return NextResponse.json(
      { error: "รายการนี้เพิ่งถูกตรวจสอบไปแล้ว กรุณารีเฟรชหน้า" },
      { status: 409 }
    );
  }

  // After the CAS, so a losing admin can't overwrite the winner's corrections.
  if (approved.activeSlipSubmissionId && body.correctedOcr) {
    const corrected = body.correctedOcr;
    await SlipSubmissionModel.findByIdAndUpdate(approved.activeSlipSubmissionId, {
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

  // Computed from the returned document, not the earlier read. Safe by construction: apply-credit
  // only moves netAmountDueSatang while the payment is unpaid/rejected, never pending_review.
  const delta = computeReviewBalanceDelta(approved.netAmountDueSatang, paidAmountSatang);

  await syncCollectionCompletion(approved.collectionId, { userId: admin.id, email: admin.email ?? "" });

  if (delta.sourceType) {
    const collection = await CollectionModel.findById(approved.collectionId, { title: 1 }).lean();
    await writeLedgerEntry({
      userId: approved.userId,
      studentRecordId: approved.studentRecordId,
      sourceType: delta.sourceType,
      amountDeltaSatang: delta.amountDeltaSatang,
      collectionId: approved.collectionId,
      paymentId: approved._id,
      reason: `ส่วนต่างจากการตรวจสอบสลิป: ${collection?.title ?? ""}`,
      actorUserId: admin.id,
    });

    // §18.6: an overpayment is the main way credit appears while other payments are still
    // open — let the member know they can spend it instead of transferring again.
    if (delta.sourceType === "overpayment") {
      await notifyCreditAvailable(approved.userId);
    }
  }

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "payment",
    action: "approved",
    entityType: "Payment",
    entityId: approved._id,
    metadata: {
      paidAmountSatang,
      netAmountDueSatang: approved.netAmountDueSatang,
      balanceDeltaSatang: delta.amountDeltaSatang,
    },
  });

  return NextResponse.json({ ok: true });
}
