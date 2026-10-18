import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { enqueueManualResend } from "@/lib/notifications/enqueue";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";

/** Rebuilds and queues the editable collection notice from current payment/collection data. */
export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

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
    return NextResponse.json({ error: "ไม่พบรายการชำระเงิน" }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId).lean();
  if (!payment) return NextResponse.json({ error: "ไม่พบรายการชำระเงิน" }, { status: 404 });

  const [collection, member] = await Promise.all([
    CollectionModel.findById(payment.collectionId).lean(),
    UserModel.findById(payment.userId, { name: 1, email: 1 }).lean(),
  ]);
  if (!collection || !member) {
    return NextResponse.json({ error: "ไม่พบข้อมูลสมาชิกหรือรายการเก็บเงิน" }, { status: 404 });
  }
  if (!member.email) {
    return NextResponse.json({ error: "สมาชิกไม่มีอีเมลสำหรับรับแจ้งเตือน" }, { status: 400 });
  }

  const snapshotMember = collection.memberSnapshot.find(
    (candidate) => String(candidate.studentRecordId) === String(payment.studentRecordId)
  );
  const appUrl = process.env.APP_URL ?? "";
  await enqueueManualResend({
    paymentId: payment._id,
    collectionId: collection._id,
    recipientUserId: payment.userId,
    recipientEmail: member.email,
    templateData: {
      memberName: snapshotMember?.name ?? member.name ?? "",
      collectionTitle: collection.title,
      reason: collection.reason ?? "",
      dueDate: collection.dueDate.toISOString(),
      originalAmountSatang: payment.originalAmountSatang,
      balanceAppliedSatang: payment.balanceAppliedSatang,
      netAmountDueSatang: payment.netAmountDueSatang,
      studentId: snapshotMember?.studentId ?? "",
      paymentUrl: `${appUrl}/payments/${payment._id}`,
    },
  });

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "notification",
    action: "manual_resend",
    entityType: "Payment",
    entityId: payment._id,
    metadata: { recipientEmail: member.email },
  });

  return NextResponse.json({ ok: true });
}
