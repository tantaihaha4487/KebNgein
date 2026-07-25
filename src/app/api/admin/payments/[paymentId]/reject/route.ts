import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireAdmin } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { writeAuditLog } from "@/lib/audit/log";
import { enqueuePaymentRejectedNotice } from "@/lib/notifications/enqueue";

type RejectBody = {
  rejectionReason?: string;
};

/** Requirement §17.5: admin rejects a pending_review payment with a reason the member will see. */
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

  const body = (await request.json()) as RejectBody;
  const rejectionReason = body.rejectionReason?.trim() ?? "";
  if (rejectionReason === "") {
    return NextResponse.json({ error: "กรุณาระบุเหตุผลที่ปฏิเสธ" }, { status: 400 });
  }

  payment.status = "rejected";
  payment.reviewedBy = new mongoose.Types.ObjectId(admin.id);
  payment.reviewedAt = new Date();
  payment.rejectionReason = rejectionReason.slice(0, 1000);
  await payment.save();

  // Reopens the collection if this rejection undid the last settled payment.
  await syncCollectionCompletion(payment.collectionId, { userId: admin.id, email: admin.email ?? "" });

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    category: "payment",
    action: "rejected",
    entityType: "Payment",
    entityId: payment._id,
    metadata: { rejectionReason: payment.rejectionReason },
  });

  const [member, collection] = await Promise.all([
    UserModel.findById(payment.userId, { name: 1, email: 1 }).lean(),
    CollectionModel.findById(payment.collectionId, { title: 1 }).lean(),
  ]);

  if (member) {
    const appUrl = process.env.APP_URL ?? "";
    await enqueuePaymentRejectedNotice({
      paymentId: payment._id,
      collectionId: payment.collectionId,
      recipientUserId: payment.userId,
      recipientEmail: member.email,
      templateData: {
        memberName: member.name,
        collectionTitle: collection?.title ?? "",
        rejectionReason: payment.rejectionReason,
        paymentUrl: `${appUrl}/payments/${payment._id}`,
      },
    });
  }

  return NextResponse.json({ ok: true });
}
