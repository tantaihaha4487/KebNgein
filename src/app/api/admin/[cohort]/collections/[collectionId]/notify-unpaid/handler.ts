import { apiAdminCohortCollectionsCollectionIdNotifyUnpaidRouteMessages as messages } from "@/i18n/messages/th/payments/api-admin";

import mongoose from "mongoose";
import { NextResponse } from "next/server";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute, type CohortRouteParams } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel, PaymentModel, UserModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { enqueueCollectionNotice } from "@/lib/notifications/enqueue";
import { writeAuditLog } from "@/lib/audit/log";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import {
  acquireCollectionMutationLock,
  releaseCollectionMutationLock,
  renewCollectionMutationLock,
} from "@/lib/billing/collection-mutation-lock";

export type NotifyUnpaidDeps = {
  authorize?: (params: CohortRouteParams) => ReturnType<typeof requireCohortAdminForRoute>;
};

export function createNotifyUnpaidPost(deps: NotifyUnpaidDeps = {}) {
  return async function POST(
    request: Request,
    { params }: { params: Promise<{ cohort: string; collectionId: string }> },
  ) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let admin;
    let groupId: string;
    try {
      const context = await (deps.authorize ?? requireCohortAdminForRoute)(params);
      admin = context.user;
      groupId = context.groupId;
    } catch (err) {
      if (err instanceof AuthorizationError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }

    const { collectionId } = await params;
    if (!mongoose.isValidObjectId(collectionId)) {
      return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    }

    await dbConnect();
    const [appSettings, collection] = await Promise.all([
      getSettings(),
      CollectionModel.findOne({ _id: collectionId, groupId }).lean(),
    ]);

    if (!collection) {
      return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    }
    if (!appSettings.emailSendingEnabled) {
      return NextResponse.json({ error: messages.emailDisabled }, { status: 409 });
    }
    if (collection.status === "cancelled") {
      return NextResponse.json({ error: messages.cancelledError }, { status: 409 });
    }

    const lock = await acquireCollectionMutationLock({
      collectionId: collection._id,
      groupId,
      mode: "payment",
    });
    if (!lock.ok) {
      return NextResponse.json({ error: lock.error }, { status: lock.status });
    }

    let queued = 0;
    let skipped = 0;
    try {
      if (!(await renewCollectionMutationLock({ collectionId: collection._id, groupId, token: lock.token }))) {
        return NextResponse.json({ error: messages.lockedError }, { status: 409 });
      }

      const openPayments = await PaymentModel.find({
        collectionId: collection._id,
        groupId: collection.groupId,
        status: { $in: ["unpaid", "rejected"] },
        netAmountDueSatang: { $gt: 0 },
        balanceInitializationPending: { $ne: true },
      }).lean();

      if (openPayments.length > 0) {
        const openPaymentIds = openPayments.map((payment) => payment._id);
        const notifiedIds = await NotificationJobModel.distinct("paymentId", {
          groupId: collection.groupId,
          collectionId: collection._id,
          type: "collection_notice",
          paymentId: { $in: openPaymentIds },
        });
        const notifiedSet = new Set(notifiedIds.map((id) => String(id)));

        const targets = openPayments.filter((payment) => !notifiedSet.has(String(payment._id)));
        skipped = openPayments.length - targets.length;

        if (targets.length > 0) {
          const userIds = targets.map((payment) => payment.userId);
          const users = await UserModel.find(
            { _id: { $in: userIds }, groupId: collection.groupId },
            { name: 1, email: 1 },
          ).lean();
          const userById = new Map(users.map((user) => [String(user._id), user]));
          const snapshotByStudentRecordId = new Map(
            collection.memberSnapshot.map((member) => [String(member.studentRecordId), member]),
          );
          const appUrl = process.env.APP_URL ?? "";

          for (const payment of targets) {
            const user = userById.get(String(payment.userId));
            if (!user?.email) {
              skipped++;
              continue;
            }
            const snap = snapshotByStudentRecordId.get(String(payment.studentRecordId));
            const enqueued = await enqueueCollectionNotice({
              groupId: collection.groupId,
              paymentId: payment._id,
              collectionId: collection._id,
              recipientUserId: payment.userId,
              recipientEmail: user.email,
              templateData: {
                memberName: snap?.name ?? user.name ?? "",
                collectionTitle: collection.title,
                reason: collection.reason ?? "",
                dueDate: collection.dueDate.toISOString(),
                originalAmountSatang: payment.originalAmountSatang,
                balanceAppliedSatang: payment.balanceAppliedSatang,
                netAmountDueSatang: payment.netAmountDueSatang,
                studentId: snap?.studentId ?? "",
                paymentUrl: `${appUrl}/payments/${payment._id}`,
              },
            });
            if (enqueued) {
              queued++;
            } else {
              skipped++;
            }
          }
        }
      }

      if (queued > 0) {
        await CollectionModel.updateOne(
          { _id: collection._id, groupId: collection.groupId },
          { $inc: { "notificationSummary.queued": queued } },
        );
        await writeAuditLog({
          actorUserId: admin.id,
          actorEmail: admin.email ?? "",
          groupId: collection.groupId,
          category: "notification",
          action: "unpaid_notices_queued",
          entityType: "Collection",
          entityId: collection._id,
          metadata: { queuedCount: queued, skippedCount: skipped },
        });
      }
    } finally {
      await releaseCollectionMutationLock({
        collectionId: collection._id,
        groupId,
        token: lock.token,
      });
    }

    return NextResponse.json({ ok: true, queued, skipped });
  };
}
