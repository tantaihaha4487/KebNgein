import { readJsonBody } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { syncCollectionCompletion } from "@/lib/billing/collection-completion";
import { writeAuditLog } from "@/lib/audit/log";
import { enqueuePaymentRejectedNotice } from "@/lib/notifications/enqueue";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";

const rejectBody = z.object({
  slipSubmissionId: z.string().regex(/^[a-f\d]{24}$/i),
  rejectionReason: z.string().trim().min(1).max(1000),
});

/** Requirement §17.5: admin rejects a pending_review payment with a reason the member will see. */
export async function POST(request: Request, { params }: { params: Promise<{ cohort: string; paymentId: string }> }) {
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

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องตรวจสอบ" }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId });
  if (!payment) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องตรวจสอบ" }, { status: 404 });
  }
  const collectionState = await CollectionModel.findOne(
    { _id: payment.collectionId, groupId },
    { status: 1 }
  ).lean();
  if (collectionState?.status === "cancelled") {
    return NextResponse.json({ error: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถตรวจสอบหรือเปลี่ยนสถานะได้" }, { status: 409 });
  }
  if (payment.status !== "pending_review") {
    return NextResponse.json({ error: "รายการนี้ไม่ได้อยู่ในสถานะรอตรวจสอบ" }, { status: 400 });
  }

  const bodyRead = await readJsonBody(request);
  if (!bodyRead.ok) return bodyRead.response;
  const parsed = rejectBody.safeParse(bodyRead.value);
  if (!parsed.success) return NextResponse.json({ error: "ข้อมูลการตรวจสลิปไม่ถูกต้อง กรุณารีเฟรชหน้าแล้วลองใหม่" }, { status: 400 });
  const { rejectionReason, slipSubmissionId } = parsed.data;

  const lock = await acquireCollectionMutationLock({ collectionId: payment.collectionId, groupId, mode: "payment" });
  if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });
  try {
    if (!await renewCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token })) {
      return NextResponse.json({ error: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า" }, { status: 409 });
    }

  // Same conditional transition as approve: whichever of the two lands first owns the outcome, so
  // a concurrent approve/reject can't leave the ledger credit from one and the rejection email
  // from the other. See the comment in the approve route.
  const rejected = await PaymentModel.findOneAndUpdate(
    { _id: payment._id, groupId, status: "pending_review", activeSlipSubmissionId: slipSubmissionId },
    {
      $inc: { mutationRevision: 1 },
      $set: {
        status: "rejected",
        reviewedBy: new mongoose.Types.ObjectId(admin.id),
        reviewedAt: new Date(),
        rejectionReason: rejectionReason.slice(0, 1000),
      },
    },
    { returnDocument: "after" }
  );

  if (!rejected) {
    return NextResponse.json(
      { error: "รายการนี้เพิ่งถูกตรวจสอบไปแล้ว กรุณารีเฟรชหน้า" },
      { status: 409 }
    );
  }

  // Release BOT Mini-QR dedup lock so the member can resubmit this transfer slip
  // with corrected amount/collection if needed.
  await SlipSubmissionModel.updateOne(
    { _id: slipSubmissionId, paymentId: payment._id, groupId },
    { $set: { isActiveForDedup: false } }
  );

  // Reopens the collection if this rejection undid the last settled payment.
  await syncCollectionCompletion(rejected.collectionId, { userId: admin.id, email: admin.email ?? "" });

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "payment",
    action: "rejected",
    entityType: "Payment",
    entityId: rejected._id,
    metadata: { rejectionReason: rejected.rejectionReason },
  });

  const [member, collection] = await Promise.all([
    UserModel.findOne({ _id: rejected.userId, groupId }, { name: 1, email: 1 }).lean(),
    CollectionModel.findOne({ _id: rejected.collectionId, groupId }, { title: 1 }).lean(),
  ]);

  if (member) {
    const appUrl = process.env.APP_URL ?? "";
    await enqueuePaymentRejectedNotice({
      groupId,
      paymentId: rejected._id,
      collectionId: rejected.collectionId,
      recipientUserId: rejected.userId,
      recipientEmail: member.email,
      templateData: {
        memberName: member.name,
        collectionTitle: collection?.title ?? "",
        // The persisted (truncated) reason from the winning transition, not the request body.
        rejectionReason: rejected.rejectionReason ?? rejectionReason,
        paymentUrl: `${appUrl}/payments/${rejected._id}`,
      },
    });
  }

    return NextResponse.json({ ok: true });
  } finally {
    await releaseCollectionMutationLock({ collectionId: payment.collectionId, groupId, token: lock.token });
  }
}
