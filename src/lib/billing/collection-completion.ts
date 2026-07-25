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

  const [meta] = await CollectionModel.aggregate<{ status: string; expected: number }>([
    { $match: { _id: new mongoose.Types.ObjectId(String(collectionId)) } },
    { $project: { status: 1, expected: { $size: { $ifNull: ["$memberSnapshot", []] } } } },
  ]);
  if (!meta) return "unchanged";

  const [totalPayments, outstandingPayments] = await Promise.all([
    PaymentModel.countDocuments({ collectionId }),
    PaymentModel.countDocuments({ collectionId, status: { $nin: SETTLED_PAYMENT_STATUSES } }),
  ]);

  // A collection with no payments at all is mid-creation, not finished.
  if (totalPayments === 0) return "unchanged";

  const settled = outstandingPayments === 0 && totalPayments >= meta.expected;
  const from = settled ? "active" : "completed";
  const to = settled ? "completed" : "active";

  const updated = await CollectionModel.findOneAndUpdate(
    { _id: collectionId, status: from },
    { $set: { status: to } },
    { returnDocument: "after" }
  );
  if (!updated) return "unchanged";

  await writeAuditLog({
    actorUserId: actor.userId,
    actorEmail: actor.email,
    category: "collection",
    action: settled ? "completed" : "reopened",
    entityType: "Collection",
    entityId: updated._id,
    metadata: { totalPayments, outstandingPayments },
  });

  return settled ? "completed" : "reopened";
}

export type ReconcileCollectionStatusesResult = {
  evaluated: number;
  drifted: number;
  completed: number;
  reopened: number;
  skippedForBudget: boolean;
};

/**
 * Self-healing sweep over every open/closed collection, for rows whose payments were
 * settled before completion was derived at all (or by a write path that crashed
 * between saving the payment and syncing its collection). Cheap enough to run from
 * the daily billing cron; `cancelled` and `draft` collections are deliberately left
 * alone, since neither is waiting on payments.
 */
export async function reconcileCollectionStatuses(
  { limit = 50, deadline = createDeadline() }: { limit?: number; deadline?: Deadline } = {}
): Promise<ReconcileCollectionStatusesResult> {
  await dbConnect();

  const [perCollection, candidates] = await Promise.all([
    PaymentModel.aggregate<{ _id: Types.ObjectId; total: number; outstanding: number }>([
      {
        $group: {
          _id: "$collectionId",
          total: { $sum: 1 },
          outstanding: {
            $sum: { $cond: [{ $in: ["$status", SETTLED_PAYMENT_STATUSES] }, 0, 1] },
          },
        },
      },
    ]),
    CollectionModel.aggregate<{
      _id: Types.ObjectId;
      status: string;
      snapshotSize: number;
    }>([
      { $match: { status: { $in: ["active", "completed"] } } },
      {
        $project: {
          status: 1,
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
