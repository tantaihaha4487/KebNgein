import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { computeCreditApplication } from "@/lib/billing/apply-balance";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { tryWriteLedgerEntry, writeLedgerEntry } from "@/lib/balance/ledger";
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

  if (payment.balanceInitializationPending) {
    return NextResponse.json({ error: "กำลังตั้งยอดเรียกเก็บเงิน กรุณารีเฟรชแล้วลองใหม่" }, { status: 409 });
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
  // Recheck alongside the balance in case authority changed after the initial guard.
  if (dbUser.status !== "active") {
    return NextResponse.json({ error: "บัญชีของคุณไม่สามารถทำรายการได้" }, { status: 403 });
  }

  const expectedNetAmountDueSatang = payment.netAmountDueSatang;
  const application = computeCreditApplication(expectedNetAmountDueSatang, dbUser.balanceSatang);
  if (application.creditAppliedSatang <= 0) {
    return NextResponse.json({ error: "คุณไม่มีเครดิตคงเหลือสำหรับรายการนี้" }, { status: 400 });
  }

  const collection = await CollectionModel.findById(payment.collectionId, { title: 1 }).lean();

  /*
    Reserve the credit before spending it.

    The payment-row compare-and-swap below stops the same payment being paid twice, but it can't
    stop one balance being spent on two *different* payments: each request guards only its own
    row, so both match. The balance has to be the thing guarded, and the only way to do that
    without transactions is a conditional $inc — read and decrement in one atomic operation, so
    the loser matches nothing.

    Balance first, payment second, deliberately. The reverse order would need three compensations
    when the balance guard fails (un-$inc the payment, undo a paid_by_credit transition, undo the
    collection-completion sync); this way there is exactly one, below.
  */
  const balanceAfterSatang = await tryWriteLedgerEntry({
    userId: payment.userId,
    studentRecordId: dbUser.studentRecordId,
    sourceType: "credit_applied",
    amountDeltaSatang: -application.creditAppliedSatang,
    requireBalanceAtLeastSatang: application.creditAppliedSatang,
    collectionId: payment.collectionId,
    paymentId: payment._id,
    reason: `ใช้เครดิตกับรายการ "${collection?.title ?? ""}"`,
  });

  if (balanceAfterSatang === null) {
    return NextResponse.json(
      { error: "เครดิตของคุณเพิ่งถูกใช้ไปแล้ว กรุณารีเฟรชหน้าแล้วลองใหม่" },
      { status: 409 }
    );
  }

  /*
    The update only lands if the payment is still open AND its net due is still the value the
    credit was computed against — so a double-tapped button or a second tab gets a 409 rather
    than applying the same credit twice.
  */
  const updated = await PaymentModel.findOneAndUpdate(
    {
      _id: payment._id,
      userId: payment.userId,
      status: { $in: ["unpaid", "rejected"] },
      netAmountDueSatang: expectedNetAmountDueSatang,
      balanceInitializationPending: { $ne: true },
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
    // The credit is already reserved, so give it back rather than leaving the member short for a
    // payment that never got discounted.
    await writeLedgerEntry({
      userId: payment.userId,
      studentRecordId: dbUser.studentRecordId,
      sourceType: "credit_applied",
      amountDeltaSatang: application.creditAppliedSatang,
      collectionId: payment.collectionId,
      paymentId: payment._id,
      reason: "คืนเครดิต: รายการถูกอัปเดตก่อนหน้า",
    });
    return NextResponse.json(
      { error: "รายการนี้เพิ่งถูกอัปเดต กรุณารีเฟรชหน้าแล้วลองใหม่" },
      { status: 409 }
    );
  }

  if (application.fullyCovered) {
    await syncCollectionCompletion(payment.collectionId, { userId: user.id, email: user.email ?? "" });
  }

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
