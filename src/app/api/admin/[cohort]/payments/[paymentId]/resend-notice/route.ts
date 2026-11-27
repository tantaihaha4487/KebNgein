import { apiAdminCohortPaymentsPaymentIdResendNoticeRouteMessages as messages } from "@/i18n/messages/th/payments/api-admin";

import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { enqueueManualResend } from "@/lib/notifications/enqueue";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";

/** Rebuilds and queues the editable collection notice from current payment/collection data. */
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

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId }).lean();
  if (!payment) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });

  const [collection, member] = await Promise.all([
    CollectionModel.findOne({ _id: payment.collectionId, groupId }).lean(),
    UserModel.findOne({ _id: payment.userId, groupId }, { name: 1, email: 1 }).lean(),
  ]);
  if (collection?.status === "cancelled") {
    return NextResponse.json({ error: messages.error }, { status: 409 });
  }
  if (!collection || !member) {
    return NextResponse.json({ error: messages.notFoundError2 }, { status: 404 });
  }
  if (!member.email) {
    return NextResponse.json({ error: messages.error2 }, { status: 400 });
  }

  const lock = await acquireCollectionMutationLock({ collectionId: collection._id, groupId, mode: "payment" });
  if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });
  try {
    if (!await renewCollectionMutationLock({ collectionId: collection._id, groupId, token: lock.token })) {
      return NextResponse.json({ error: messages.error3 }, { status: 409 });
    }

  const snapshotMember = collection.memberSnapshot.find(
    (candidate) => String(candidate.studentRecordId) === String(payment.studentRecordId)
  );
  const appUrl = process.env.APP_URL ?? "";
  await enqueueManualResend({
    groupId,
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
    groupId,
    category: "notification",
    action: "manual_resend",
    entityType: "Payment",
    entityId: payment._id,
    metadata: { recipientEmail: member.email },
  });

    return NextResponse.json({ ok: true });
  } finally {
    await releaseCollectionMutationLock({ collectionId: collection._id, groupId, token: lock.token });
  }
}
