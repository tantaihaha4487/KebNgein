import type { Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { writeAuditLog } from "@/lib/audit/log";
import type { PaymentStatus } from "@/lib/constants";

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

  const [totalPayments, outstandingPayments] = await Promise.all([
    PaymentModel.countDocuments({ collectionId }),
    PaymentModel.countDocuments({ collectionId, status: { $nin: SETTLED_PAYMENT_STATUSES } }),
  ]);

  // A collection with no payments at all is mid-creation, not finished.
  if (totalPayments === 0) return "unchanged";

  const settled = outstandingPayments === 0;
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
  completed: number;
  reopened: number;
};

/**
 * Self-healing sweep over every open/closed collection, for rows whose payments were
 * settled before completion was derived at all (or by a write path that crashed
 * between saving the payment and syncing its collection). Cheap enough to run from
 * the daily billing cron; `cancelled` and `draft` collections are deliberately left
 * alone, since neither is waiting on payments.
 */
export async function reconcileCollectionStatuses(): Promise<ReconcileCollectionStatusesResult> {
  await dbConnect();

  const collections = await CollectionModel.find({ status: { $in: ["active", "completed"] } }, { _id: 1 }).lean();
  const result: ReconcileCollectionStatusesResult = { evaluated: collections.length, completed: 0, reopened: 0 };

  for (const collection of collections) {
    const outcome = await syncCollectionCompletion(collection._id);
    if (outcome === "completed") result.completed++;
    else if (outcome === "reopened") result.reopened++;
  }

  return result;
}
