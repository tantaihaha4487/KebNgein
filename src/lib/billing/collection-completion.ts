import mongoose, { type Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import type { PaymentStatus } from "@/lib/constants";
import { createDeadline, type Deadline } from "@/lib/runtime/deadline";

/**
 * Payment statuses that need nothing further from the member. `rejected` and
 * `unpaid` (and its read-time `overdue` display, which is never persisted — see
 * lib/billing/overdue.ts) are all still open, and `pending_review` is waiting on
 * an admin, so none of them count as settled.
 */
export const SETTLED_PAYMENT_STATUSES: readonly PaymentStatus[] = ["paid", "paid_by_credit"];

export type CollectionCompletionResult = "completed" | "reopened" | "unchanged";

export type CollectionCompletionActor = { userId: string | null; email: string };

const SYSTEM_ACTOR: CollectionCompletionActor = { userId: null, email: "system" };

/** Replay the historical transition audit, even if payment state has since changed. */
export async function recoverPendingCollectionCompletion(collectionId: Types.ObjectId | string): Promise<void> {
  await dbConnect();
  const collection = await CollectionModel.findById(collectionId, { pendingCompletionAudit: 1, groupId: 1 }).lean();
  const pending = collection?.pendingCompletionAudit;
  if (!collection || !pending) return;
  await writeAuditLog({
    operationId: pending.operationId,
    actorUserId: pending.actorUserId ? String(pending.actorUserId) : null,
    actorEmail: pending.actorEmail,
    groupId: collection.groupId,
    category: "collection", action: pending.action,
    entityType: "Collection", entityId: collection._id,
    metadata: { totalPayments: pending.totalPayments, outstandingPayments: pending.outstandingPayments },
  });
  await CollectionModel.updateOne(
    { _id: collection._id, groupId: collection.groupId, "pendingCompletionAudit.operationId": pending.operationId },
    { $set: { pendingCompletionAudit: null } }
  );
}

/** Bounded recovery includes correctly derived collections that have only an audit pending. */
export async function recoverPendingCollectionCompletions(deadline: Deadline = createDeadline(), groupId?: string) {
  await dbConnect();
  let attempted = 0;
  let recovered = 0;
  let failed = 0;
  let afterId: Types.ObjectId | undefined;
  while (!deadline.expired()) {
    const collections = await CollectionModel.find(
      {
        pendingCompletionAudit: { $ne: null },
        ...(groupId ? { groupId: new mongoose.Types.ObjectId(groupId) } : {}),
        ...(afterId ? { _id: { $gt: afterId } } : {}),
      },
      { pendingCompletionAudit: 1 }
    ).sort({ _id: 1 }).limit(25).lean();
    if (collections.length === 0) break;
    for (const collection of collections) {
      if (deadline.expired()) break;
      afterId = collection._id;
      attempted++;
      try {
        await recoverPendingCollectionCompletion(collection._id);
        const current = await CollectionModel.findById(collection._id, { pendingCompletionAudit: 1 }).lean();
        if (String(current?.pendingCompletionAudit?.operationId) !== String(collection.pendingCompletionAudit?.operationId)) recovered++;
        else failed++;
      } catch { failed++; }
    }
  }
  return { attempted, recovered, failed, skippedForBudget: deadline.expired() };
}

/**
 * Requirement §11 + §24: a collection's `completed` status is derived from its
 * payments, not set by hand — every payment settled means the collection is done.
 * Call this after any write that can change a payment's status (approve, reject,
 * credit application, creation). It also *reopens* a completed collection when a
 * payment goes back to open (an admin rejecting a slip they previously approved),
 * so the status can never get stuck ahead of reality.
 *
 * The transition is an atomic conditional update rather than a read-then-save, so
 * two payments settling concurrently can't both write "completed" and produce two
 * audit entries — the loser matches nothing and reports "unchanged".
 */
export async function syncCollectionCompletion(
  collectionId: Types.ObjectId | string,
  actor: CollectionCompletionActor = SYSTEM_ACTOR
): Promise<CollectionCompletionResult> {
  await dbConnect();
  await recoverPendingCollectionCompletion(collectionId);

  const [meta] = await CollectionModel.aggregate<{ status: string; expected: number; groupId: Types.ObjectId }>([
    { $match: { _id: new mongoose.Types.ObjectId(String(collectionId)) } },
    { $project: { status: 1, groupId: 1, expected: { $size: { $ifNull: ["$memberSnapshot", []] } } } },
  ]);
  if (!meta) return "unchanged";

  const [totalPayments, outstandingPayments] = await Promise.all([
    PaymentModel.countDocuments({ collectionId, groupId: meta.groupId }),
    PaymentModel.countDocuments({ collectionId, groupId: meta.groupId, status: { $nin: SETTLED_PAYMENT_STATUSES } }),
  ]);

  // A collection with no payments at all is mid-creation, not finished.
  if (totalPayments === 0) return "unchanged";

  const settled = outstandingPayments === 0 && totalPayments >= meta.expected;
  const from = settled ? "active" : "completed";
  const to = settled ? "completed" : "active";

  const updated = await CollectionModel.findOneAndUpdate(
    { _id: collectionId, groupId: meta.groupId, status: from, pendingCompletionAudit: null },
    { $set: { status: to, pendingCompletionAudit: {
      operationId: new mongoose.Types.ObjectId(),
      action: settled ? "completed" : "reopened",
      actorUserId: actor.userId,
      actorEmail: actor.email,
      totalPayments, outstandingPayments,
    } } },
    { returnDocument: "after" }
  );
  await recoverPendingCollectionCompletion(collectionId);
  if (!updated) return "unchanged";

  return settled ? "completed" : "reopened";
}

export type ReconcileCollectionStatusesResult = {
  evaluated: number;
  drifted: number;
  completed: number;
  reopened: number;
  skippedForBudget: boolean;
  recoveredAudits: Awaited<ReturnType<typeof recoverPendingCollectionCompletions>>;
};

/**
 * Self-healing sweep over every open/closed collection, for rows whose payments were
 * settled before completion was derived at all (or by a write path that crashed
 * between saving the payment and syncing its collection). Cheap enough to run from
 * the daily billing cron; `cancelled` and `draft` collections are deliberately left
 * alone, since neither is waiting on payments.
 */
export async function reconcileCollectionStatuses(
  { limit = 50, deadline = createDeadline(), groupId }: { limit?: number; deadline?: Deadline; groupId?: string } = {}
): Promise<ReconcileCollectionStatusesResult> {
  await dbConnect();
  const recoveredAudits = await recoverPendingCollectionCompletions(deadline, groupId);
  if (deadline.expired()) {
    return { evaluated: 0, drifted: 0, completed: 0, reopened: 0, skippedForBudget: true, recoveredAudits };
  }

  const groupMatch = groupId ? { groupId: new mongoose.Types.ObjectId(groupId) } : {};
  const [perCollection, candidates] = await Promise.all([
    PaymentModel.aggregate<{ _id: Types.ObjectId; groupId: Types.ObjectId; total: number; outstanding: number }>([
      ...(groupId ? [{ $match: groupMatch }] : []),
      {
        $group: {
          _id: "$collectionId",
          groupId: { $first: "$groupId" },
          total: { $sum: 1 },
          outstanding: {
            $sum: { $cond: [{ $in: ["$status", SETTLED_PAYMENT_STATUSES] }, 0, 1] },
          },
        },
      },
    ]),
    CollectionModel.aggregate<{
      _id: Types.ObjectId;
      groupId: Types.ObjectId;
      status: string;
      snapshotSize: number;
    }>([
      { $match: { status: { $in: ["active", "completed"] }, ...groupMatch } },
      {
        $project: {
          status: 1,
          groupId: 1,
          snapshotSize: { $size: { $ifNull: ["$memberSnapshot", []] } },
        },
      },
    ]),
  ]);

  const byId = new Map(perCollection.map((payment) => [String(payment._id), payment]));
  const drifted = candidates.filter((collection) => {
    const payment = byId.get(String(collection._id));
    const settled =
      !!payment &&
      payment.total > 0 &&
      payment.outstanding === 0 &&
      payment.total >= collection.snapshotSize;
    return collection.status !== (settled ? "completed" : "active");
  });
  const result: ReconcileCollectionStatusesResult = {
    evaluated: candidates.length,
    drifted: drifted.length,
    completed: 0,
    reopened: 0,
    skippedForBudget: false,
    recoveredAudits,
  };

  for (const collection of drifted.slice(0, Math.max(0, limit))) {
    if (deadline.expired()) {
      result.skippedForBudget = true;
      break;
    }
    const outcome = await syncCollectionCompletion(collection._id);
    if (outcome === "completed") result.completed++;
    else if (outcome === "reopened") result.reopened++;
  }

  return result;
}
