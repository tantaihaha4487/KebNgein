import type { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, StudentRecordModel, UserModel } from "@/lib/db/models";
import { getCohortById, getCohortSettings } from "@/lib/cohorts";
import { getSettings } from "@/lib/settings/get-settings";
import { isEligibleForCollection } from "@/lib/billing/collection-snapshot";
import { initializePaymentBalance } from "@/lib/balance/ledger";
import { syncCollectionCompletion, type CollectionCompletionActor } from "@/lib/billing/collection-completion";
import {
  acquireCollectionMutationLock,
  releaseCollectionMutationLock,
  renewCollectionMutationLock,
} from "@/lib/billing/collection-mutation-lock";
import { writeAuditLog } from "@/lib/audit/log";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";

export type RetroactiveBillingSource = "self_onboarding" | "admin_approve" | "admin_link";

export type BackfillRetroactiveBillingInput = {
  userId: Types.ObjectId | string;
  groupId: Types.ObjectId | string;
  source: RetroactiveBillingSource;
  actor?: CollectionCompletionActor;
};

export type BackfillRetroactiveBillingResult = {
  enabled: boolean;
  collectionsChecked: number;
  paymentsCreated: number;
  paidByCredit: number;
  skippedForLock: number;
};

/**
 * Retroactively creates payments for a newly linked active member across all non-cancelled
 * collections in their cohort when `AppSettings.billRetroactivelyOnMemberLink` is enabled.
 * Deliberately never enqueues email notifications; admins can trigger unpaid notices manually.
 */
export async function backfillMemberRetroactiveCollections(
  input: BackfillRetroactiveBillingInput,
): Promise<BackfillRetroactiveBillingResult> {
  await dbConnect();
  const appSettings = await getSettings();
  if (!appSettings.billRetroactivelyOnMemberLink) {
    return { enabled: false, collectionsChecked: 0, paymentsCreated: 0, paidByCredit: 0, skippedForLock: 0 };
  }

  const groupId = String(input.groupId);
  const [user, cohort, cohortSettings] = await Promise.all([
    UserModel.findById(input.userId, {
      status: 1,
      name: 1,
      email: 1,
      isSuperAdmin: 1,
      isGroupAdmin: 1,
      studentRecordId: 1,
      groupId: 1,
    }).lean(),
    getCohortById(groupId),
    getCohortSettings(groupId),
  ]);

  if (!user || !cohort || cohort.status !== "active" || !user.studentRecordId) {
    return { enabled: true, collectionsChecked: 0, paymentsCreated: 0, paidByCredit: 0, skippedForLock: 0 };
  }
  if (String(user.groupId) !== groupId) {
    return { enabled: true, collectionsChecked: 0, paymentsCreated: 0, paidByCredit: 0, skippedForLock: 0 };
  }

  const studentRecord = await StudentRecordModel.findOne(
    { _id: user.studentRecordId, groupId },
    { studentId: 1, status: 1, groupId: 1 },
  ).lean();
  if (!studentRecord) {
    return { enabled: true, collectionsChecked: 0, paymentsCreated: 0, paidByCredit: 0, skippedForLock: 0 };
  }

  if (
    !isEligibleForCollection(
      {
        status: user.status,
        isSuperAdmin: user.isSuperAdmin,
        isGroupAdmin: user.isGroupAdmin,
        studentRecordId: studentRecord._id,
        studentRecordStatus: studentRecord.status,
      },
      cohortSettings,
    )
  ) {
    return { enabled: true, collectionsChecked: 0, paymentsCreated: 0, paidByCredit: 0, skippedForLock: 0 };
  }

  const collections = await CollectionModel.find(
    { groupId, status: { $in: ["active", "completed"] } },
    { _id: 1, groupId: 1, amountPerMemberSatang: 1 },
  )
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  const completionActor: CollectionCompletionActor = input.actor ?? {
    userId: String(user._id),
    email: user.email ?? "",
  };

  let paymentsCreated = 0;
  let paidByCredit = 0;
  let skippedForLock = 0;

  for (const collection of collections) {
    const lock = await acquireCollectionMutationLock({
      collectionId: collection._id,
      groupId,
      mode: "payment",
    });
    if (!lock.ok) {
      skippedForLock++;
      continue;
    }

    try {
      if (!(await renewCollectionMutationLock({ collectionId: collection._id, groupId, token: lock.token }))) {
        skippedForLock++;
        continue;
      }

      await CollectionModel.updateOne(
        { _id: collection._id, groupId, "memberSnapshot.studentRecordId": { $ne: studentRecord._id } },
        {
          $push: {
            memberSnapshot: {
              userId: user._id,
              studentRecordId: studentRecord._id,
              studentId: studentRecord.studentId,
              name: user.name,
            },
          },
        },
      );

      let payment = await PaymentModel.findOne({
        groupId,
        collectionId: collection._id,
        userId: user._id,
      }).lean();

      let createdHere = false;
      if (!payment) {
        try {
          const created = await PaymentModel.create({
            groupId,
            collectionId: collection._id,
            userId: user._id,
            studentRecordId: studentRecord._id,
            originalAmountSatang: collection.amountPerMemberSatang,
            netAmountDueSatang: collection.amountPerMemberSatang,
            balanceInitializationPending: true,
            status: "unpaid",
          });
          payment = created.toObject();
          createdHere = true;
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
          payment = await PaymentModel.findOne({
            groupId,
            collectionId: collection._id,
            userId: user._id,
          }).lean();
        }
      }

      if (!payment) continue;

      if (payment.balanceInitializationPending) {
        await initializePaymentBalance(payment._id);
      }

      const finalized = await PaymentModel.findById(payment._id, { status: 1, balanceInitializationPending: 1 }).lean();
      if (createdHere) {
        paymentsCreated++;
        if (finalized && !finalized.balanceInitializationPending && finalized.status === "paid_by_credit") {
          paidByCredit++;
        }
      }

      await syncCollectionCompletion(collection._id, completionActor);
    } finally {
      await releaseCollectionMutationLock({ collectionId: collection._id, groupId, token: lock.token });
    }
  }

  if (paymentsCreated > 0) {
    await writeAuditLog({
      actorUserId: completionActor.userId,
      actorEmail: completionActor.email,
      groupId,
      category: "collection",
      action: "retroactive_billed",
      entityType: "User",
      entityId: user._id,
      metadata: {
        source: input.source,
        collectionsChecked: collections.length,
        paymentsCreated,
        paidByCredit,
        skippedForLock,
      },
    });
  }

  return {
    enabled: true,
    collectionsChecked: collections.length,
    paymentsCreated,
    paidByCredit,
    skippedForLock,
  };
}
