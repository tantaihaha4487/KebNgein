import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { computeCreditApplication } from "@/lib/billing/apply-balance";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { writeLedgerEntry } from "@/lib/balance/ledger";
import { writeAuditLog } from "@/lib/audit/log";

/**
 * Requirement §18.6: member spends their own credit on an open payment, from the web only.
 * The email notice deliberately carries no apply action — it just links here.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  let user;
  try {
    user = await requireActiveMember();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId);
  if (!payment || String(payment.userId) !== user.id) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  }

  if (payment.status === "pending_review") {
    return NextResponse.json({ error: "มีสลิปที่รอตรวจสอบอยู่แล้ว กรุณารอผลการตรวจสอบ" }, { status: 400 });
  }
  if (payment.status === "paid" || payment.status === "paid_by_credit") {
    return NextResponse.json({ error: "รายการนี้ชำระเงินแล้ว" }, { status: 400 });
  }

  // Balance is read fresh from the DB, never from session claims — the JWT holds no balance,
  // and even a stale read here is caught by the compare-and-swap below.
  const dbUser = await UserModel.findById(user.id, { balanceSatang: 1, studentRecordId: 1, status: 1 }).lean();
  if (!dbUser?.studentRecordId) {
    return NextResponse.json({ error: "ไม่พบข้อมูลนักศึกษาของคุณ" }, { status: 400 });
  }
  // requireActiveMember() trusts the JWT, which can be up to 12h stale. This row is already
  // loaded for the balance, so re-checking status here costs nothing and stops a member disabled
  // mid-session from still spending credit.
  if (dbUser.status !== "active") {
    return NextResponse.json({ error: "บัญชีของคุณไม่สามารถทำรายการได้" }, { status: 403 });
  }

  const expectedNetAmountDueSatang = payment.netAmountDueSatang;
  const application = computeCreditApplication(expectedNetAmountDueSatang, dbUser.balanceSatang);
  if (application.creditAppliedSatang <= 0) {
    return NextResponse.json({ error: "คุณไม่มีเครดิตคงเหลือสำหรับรายการนี้" }, { status: 400 });
  }

  /*
    No multi-document transactions (see AGENTS.md), so the double-spend guard lives in the
    filter: the update only lands if the payment is still open AND its net due is still the
    value the credit was computed against. A concurrent second request (double-tapped button,
    two tabs) computed the same credit from the same balance, but the first write already
    moved netAmountDueSatang, so the second matches nothing and gets a 409 instead of
    applying the same credit twice.
  */
  const updated = await PaymentModel.findOneAndUpdate(
    {
      _id: payment._id,
      userId: payment.userId,
      status: { $in: ["unpaid", "rejected"] },
      netAmountDueSatang: expectedNetAmountDueSatang,
    },
    {
      $inc: {
        balanceAppliedSatang: application.creditAppliedSatang,
        netAmountDueSatang: -application.creditAppliedSatang,
      },
      ...(application.fullyCovered ? { $set: { status: "paid_by_credit" } } : {}),
    },
    { returnDocument: "after" }
  );

  if (!updated) {
    return NextResponse.json(
      { error: "รายการนี้เพิ่งถูกอัปเดต กรุณารีเฟรชหน้าแล้วลองใหม่" },
      { status: 409 }
    );
  }

  /*
    Payment first, ledger second — the same order create-collection.ts uses. A crash in
    between leaves the payment discounted without the matching ledger debit; recomputeUserBalance
    would then restore the credit. That window is accepted here for consistency with the
    existing flow rather than solved with a different scheme.
  */
  if (application.fullyCovered) {
    await syncCollectionCompletion(payment.collectionId, { userId: user.id, email: user.email ?? "" });
  }

  const collection = await CollectionModel.findById(payment.collectionId, { title: 1 }).lean();
  const balanceAfterSatang = await writeLedgerEntry({
    userId: payment.userId,
    studentRecordId: dbUser.studentRecordId,
    sourceType: "credit_applied",
    amountDeltaSatang: -application.creditAppliedSatang,
    collectionId: payment.collectionId,
    paymentId: payment._id,
    reason: `ใช้เครดิตกับรายการ "${collection?.title ?? ""}"`,
  });

  await writeAuditLog({
    actorUserId: user.id,
    actorEmail: user.email ?? "",
    category: "balance",
    action: "credit_applied",
    entityType: "Payment",
    entityId: payment._id,
    metadata: {
      creditAppliedSatang: application.creditAppliedSatang,
      netAmountDueSatang: updated.netAmountDueSatang,
      balanceAfterSatang,
      fullyCovered: application.fullyCovered,
    },
  });

  return NextResponse.json({
    ok: true,
    creditAppliedSatang: application.creditAppliedSatang,
    netAmountDueSatang: updated.netAmountDueSatang,
    balanceAfterSatang,
    fullyCovered: application.fullyCovered,
  });
}
