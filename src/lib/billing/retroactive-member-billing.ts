import mongoose, { type Types } from "mongoose";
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

export const RETROACTIVE_BILLING_RETRY_MS = 60_000;

export type RetroactiveBillingSource = "self_onboarding" | "admin_approve" | "admin_link";

export type PendingRetroactiveBillingIntent = {
  groupId: Types.ObjectId;
  source: RetroactiveBillingSource;
  actorUserId: string | null;
  actorEmail: string;
  enrolledAt: Date;
  nextAttemptAt: Date;
};

export type BackfillRetroactiveBillingInput = {
  userId: Types.ObjectId | string;
  groupId: Types.ObjectId | string;
  source: RetroactiveBillingSource;
  actor?: CollectionCompletionActor;
  /** Used by durable recovery after the toggle check has already committed on `User.pendingRetroactiveBilling`. */
  ignoreGlobalToggle?: boolean;
  /** Restricts recovery to collections that existed when the user enrolled, avoiding late-added collections. */
  maxCollectionCreatedAt?: Date;
  /** Optional hook for concurrency tests before acquiring a collection lease. */
  onBeforeAcquireLease?: (collectionId: string) => Promise<void>;
};

export type BackfillRetroactiveBillingResult = {
  enabled: boolean;
  collectionsChecked: number;
  paymentsCreated: number;
  paidByCredit: number;
  skippedForLock: number;
};

export type ScheduleRetroactiveBillingResult = BackfillRetroactiveBillingResult & {
  deferred: boolean;
};

export type ProcessPendingRetroactiveBillingsResult = {
  attempted: number;
  completed: number;
  deferred: number;
  paymentsCreated: number;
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
  if (!input.ignoreGlobalToggle) {
    const appSettings = await getSettings();
    if (!appSettings.billRetroactivelyOnMemberLink) {
      return { enabled: false, collectionsChecked: 0, paymentsCreated: 0, paidByCredit: 0, skippedForLock: 0 };
    }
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
    {
      groupId,
      status: { $in: ["active", "completed"] },
      ...(input.maxCollectionCreatedAt ? { createdAt: { $lte: input.maxCollectionCreatedAt } } : {}),
    },
    { _id: 1 },
  )
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  const completionActor: CollectionCompletionActor = {
    userId: input.actor ? input.actor.userId : String(user._id),
    email: input.actor?.email || user.email || "system",
  };

  let paymentsCreated = 0;
  let paidByCredit = 0;
  let skippedForLock = 0;

  for (const collection of collections) {
    if (input.onBeforeAcquireLease) {
      await input.onBeforeAcquireLease(String(collection._id));
    }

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

      // Re-read under the shared lease so an edit or cancellation that finished right before
      // lease acquisition is observed instead of using a stale amount/status from the initial scan.
      const freshCollection = await CollectionModel.findOne(
        { _id: collection._id, groupId, status: { $in: ["active", "completed"] } },
        { _id: 1, amountPerMemberSatang: 1 },
      ).lean();
      if (!freshCollection) {
        continue;
      }

      await CollectionModel.updateOne(
        { _id: freshCollection._id, groupId, "memberSnapshot.studentRecordId": { $ne: studentRecord._id } },
        {
          $push: {
            memberSnapshot: {
              userId: user._id,
              studentRecordId: studentRecord._id,
              studentId: studentRecord.studentId,
              name: user.name,
              retroactive: true,
            },
          },
        },
      );

      let payment = await PaymentModel.findOne({
        groupId,
        collectionId: freshCollection._id,
        userId: user._id,
      }).lean();

      let createdHere = false;
      if (!payment) {
        try {
          const created = await PaymentModel.create({
            groupId,
            collectionId: freshCollection._id,
            userId: user._id,
            studentRecordId: studentRecord._id,
            originalAmountSatang: freshCollection.amountPerMemberSatang,
            netAmountDueSatang: freshCollection.amountPerMemberSatang,
            retroactive: true,
            balanceInitializationPending: true,
            status: "unpaid",
          });
          payment = created.toObject();
          createdHere = true;
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
          payment = await PaymentModel.findOne({
            groupId,
            collectionId: freshCollection._id,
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

/**
 * Evaluates whether retroactive billing on member link is enabled in system settings.
 * Callers must perform this fallible read before taking an exclusive StudentRecord claim.
 */
export async function isRetroactiveBillingEnabled(): Promise<boolean> {
  await dbConnect();
  const appSettings = await getSettings();
  return Boolean(appSettings.billRetroactivelyOnMemberLink);
}

/**
 * Purely constructs the durable retry payload to be persisted atomically alongside user activation/link.
 */
export function buildPendingRetroactiveBillingIntent(input: {
  groupId: Types.ObjectId | string;
  source: RetroactiveBillingSource;
  actor?: CollectionCompletionActor;
  now?: () => Date;
}): PendingRetroactiveBillingIntent {
  const enrolledAt = (input.now ?? (() => new Date()))();
  return {
    groupId: new mongoose.Types.ObjectId(String(input.groupId)),
    source: input.source,
    actorUserId: input.actor?.userId ?? null,
    actorEmail: input.actor?.email ?? "",
    enrolledAt,
    nextAttemptAt: enrolledAt,
  };
}

/**
 * Evaluates the global toggle at enrollment time and builds the durable retry payload to be
 * written atomically alongside the user activation/link update.
 */
export async function preparePendingRetroactiveBilling(input: {
  groupId: Types.ObjectId | string;
  source: RetroactiveBillingSource;
  actor?: CollectionCompletionActor;
  now?: () => Date;
}): Promise<PendingRetroactiveBillingIntent | null> {
  if (!(await isRetroactiveBillingEnabled())) {
    return null;
  }
  return buildPendingRetroactiveBillingIntent(input);
}

/**
 * Executes retroactive billing for a prepared `pendingRetroactiveBilling` intent already
 * persisted on the user, clearing the marker once all collections complete without lock skips.
 */
export async function runPreparedRetroactiveBilling(input: {
  userId: Types.ObjectId | string;
  pending: PendingRetroactiveBillingIntent | null | undefined;
  now?: () => Date;
}): Promise<ScheduleRetroactiveBillingResult> {
  if (!input.pending) {
    return {
      enabled: false,
      collectionsChecked: 0,
      paymentsCreated: 0,
      paidByCredit: 0,
      skippedForLock: 0,
      deferred: false,
    };
  }

  await dbConnect();
  const getNow = input.now ?? (() => new Date());
  const { pending } = input;

  try {
    const res = await backfillMemberRetroactiveCollections({
      userId: input.userId,
      groupId: pending.groupId,
      source: pending.source,
      actor: pending.actorUserId || pending.actorEmail
        ? { userId: pending.actorUserId ?? null, email: pending.actorEmail ?? "" }
        : undefined,
      ignoreGlobalToggle: true,
      maxCollectionCreatedAt: pending.enrolledAt,
    });

    if (res.skippedForLock === 0) {
      await UserModel.updateOne(
        { _id: input.userId, "pendingRetroactiveBilling.enrolledAt": pending.enrolledAt },
        { $set: { pendingRetroactiveBilling: null } },
      );
      return { ...res, deferred: false };
    }

    await UserModel.updateOne(
      { _id: input.userId, "pendingRetroactiveBilling.enrolledAt": pending.enrolledAt },
      {
        $set: {
          "pendingRetroactiveBilling.nextAttemptAt": new Date(
            getNow().getTime() + RETROACTIVE_BILLING_RETRY_MS,
          ),
        },
      },
    ).catch(() => {});
    return { ...res, deferred: true };
  } catch (err) {
    console.error("Retroactive billing backfill failed; retained pending recovery", err);
    await UserModel.updateOne(
      { _id: input.userId, "pendingRetroactiveBilling.enrolledAt": pending.enrolledAt },
      {
        $set: {
          "pendingRetroactiveBilling.nextAttemptAt": new Date(
            getNow().getTime() + RETROACTIVE_BILLING_RETRY_MS,
          ),
        },
      },
    ).catch(() => {});
    return {
      enabled: true,
      collectionsChecked: 0,
      paymentsCreated: 0,
      paidByCredit: 0,
      skippedForLock: 0,
      deferred: true,
    };
  }
}

/**
 * Records a durable `pendingRetroactiveBilling` intent before running backfill so any
 * locked collection or transient failure is automatically retried by cron until complete.
 */
export async function scheduleAndRunRetroactiveBilling(
  input: Omit<BackfillRetroactiveBillingInput, "ignoreGlobalToggle" | "maxCollectionCreatedAt"> & {
    now?: () => Date;
  },
): Promise<ScheduleRetroactiveBillingResult> {
  const pending = await preparePendingRetroactiveBilling({
    groupId: input.groupId,
    source: input.source,
    actor: input.actor,
    now: input.now,
  });
  if (!pending) {
    return {
      enabled: false,
      collectionsChecked: 0,
      paymentsCreated: 0,
      paidByCredit: 0,
      skippedForLock: 0,
      deferred: false,
    };
  }

  await UserModel.updateOne(
    { _id: input.userId },
    { $set: { pendingRetroactiveBilling: pending } },
  );

  return runPreparedRetroactiveBilling({
    userId: input.userId,
    pending,
    now: input.now,
  });
}

/** Reconciles any members whose retroactive billing hit a temporary collection lock or transient error. */
export async function processPendingRetroactiveBillings(
  options: { limit?: number; now?: () => Date; groupId?: string } = {},
): Promise<ProcessPendingRetroactiveBillingsResult> {
  await dbConnect();
  const limit = options.limit ?? 25;
  const getNow = options.now ?? (() => new Date());

  let attempted = 0;
  let completed = 0;
  let deferred = 0;
  let paymentsCreated = 0;

  for (let i = 0; i < limit; i++) {
    const claimTime = getNow();
    const claimed = await UserModel.findOneAndUpdate(
      {
        "pendingRetroactiveBilling.nextAttemptAt": { $lte: claimTime },
        ...(options.groupId ? { "pendingRetroactiveBilling.groupId": options.groupId } : {}),
      },
      {
        $set: {
          "pendingRetroactiveBilling.nextAttemptAt": new Date(
            claimTime.getTime() + RETROACTIVE_BILLING_RETRY_MS,
          ),
        },
      },
      {
        sort: { "pendingRetroactiveBilling.nextAttemptAt": 1, _id: 1 },
        returnDocument: "after",
        projection: { pendingRetroactiveBilling: 1 },
      },
    ).lean();

    const pending = claimed?.pendingRetroactiveBilling;
    if (!claimed || !pending) break;
    attempted++;

    try {
      const res = await backfillMemberRetroactiveCollections({
        userId: claimed._id,
        groupId: pending.groupId,
        source: pending.source as RetroactiveBillingSource,
        actor: pending.actorUserId || pending.actorEmail
          ? { userId: pending.actorUserId ?? null, email: pending.actorEmail ?? "" }
          : undefined,
        ignoreGlobalToggle: true,
        maxCollectionCreatedAt: pending.enrolledAt,
      });
      paymentsCreated += res.paymentsCreated;

      if (res.skippedForLock === 0) {
        await UserModel.updateOne(
          { _id: claimed._id, "pendingRetroactiveBilling.enrolledAt": pending.enrolledAt },
          { $set: { pendingRetroactiveBilling: null } },
        );
        completed++;
      } else {
        deferred++;
      }
    } catch {
      deferred++;
    }
  }

  return { attempted, completed, deferred, paymentsCreated };
}
