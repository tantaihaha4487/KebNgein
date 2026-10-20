import mongoose, { type Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel } from "@/lib/db/models";

const LOCK_LEASE_MS = 5 * 60 * 1000;

export type CollectionMutationMode = "payment" | "edit" | "cancel";
export type CollectionMutationLockResult =
  | { ok: true; token: Types.ObjectId }
  | { ok: false; status: 404 | 409; error: string };

/**
 * A short Mongo compare-and-set lock between payment mutations and collection edit/cancel:
 * payment actions hold shared leases (many at once), edit/cancel hold the exclusive lock.
 * Leases expire so a crashed request can't lock a collection forever; long operations renew
 * before each payment write. Payment documents still use mutationRevision CAS as their final guard.
 */
export async function acquireCollectionMutationLock(input: {
  collectionId: Types.ObjectId | string;
  groupId: Types.ObjectId | string;
  mode: CollectionMutationMode;
}): Promise<CollectionMutationLockResult> {
  await dbConnect();
  const collection = await CollectionModel.findOne(
    { _id: input.collectionId, groupId: input.groupId },
    { status: 1, mutationLock: 1, pendingEdit: 1, pendingCancellation: 1 }
  ).lean();
  if (!collection) return { ok: false, status: 404, error: "ไม่พบรายการเก็บเงิน" };

  const isResumingCancel = input.mode === "cancel" && collection.status === "cancelled" && collection.pendingCancellation;
  if (input.mode === "payment" && collection.status === "cancelled") {
    return { ok: false, status: 409, error: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถทำรายการได้" };
  }
  if (input.mode === "payment" && collection.status !== "active" && collection.status !== "completed") {
    return { ok: false, status: 409, error: "รายการนี้ไม่อยู่ในสถานะที่ทำรายการได้" };
  }
  if (input.mode === "edit" && collection.status !== "active") {
    return { ok: false, status: 409, error: "แก้ไขได้เฉพาะรายการที่กำลังเก็บเงิน" };
  }
  if (input.mode === "cancel" && collection.status !== "active" && !isResumingCancel) {
    return { ok: false, status: 409, error: "ยกเลิกได้เฉพาะรายการที่กำลังเก็บเงิน" };
  }
  if (input.mode !== "edit" && collection.pendingEdit) {
    return { ok: false, status: 409, error: "กำลังบันทึกการแก้ไขรายการ กรุณาลองใหม่" };
  }
  if (input.mode !== "cancel" && collection.pendingCancellation) {
    return { ok: false, status: 409, error: "กำลังดำเนินการยกเลิกรายการ กรุณาลองใหม่" };
  }

  const now = new Date();
  const token = new mongoose.Types.ObjectId();
  const lease = { token, leaseExpiresAt: new Date(now.getTime() + LOCK_LEASE_MS) };
  // Drop leases left behind by crashed requests so they can't block edit/cancel past expiry.
  await CollectionModel.updateOne(
    { _id: input.collectionId, groupId: input.groupId },
    { $pull: { paymentLeases: { leaseExpiresAt: { $lte: now } } } }
  );
  const stateFilter: Record<string, unknown> = {
    _id: input.collectionId,
    groupId: input.groupId,
    status: collection.status,
    $or: [
      { mutationLock: null },
      { "mutationLock.leaseExpiresAt": { $lte: now } },
      { mutationLock: { $exists: false } },
    ],
  };
  if (collection.pendingEdit) {
    stateFilter["pendingEdit.operationId"] = collection.pendingEdit.operationId;
  } else {
    stateFilter.pendingEdit = null;
  }
  if (collection.pendingCancellation) {
    stateFilter["pendingCancellation.operationId"] = collection.pendingCancellation.operationId;
  } else {
    stateFilter.pendingCancellation = null;
  }

  // Payment actions share the collection: each adds its own lease and only waits on an
  // edit/cancel lock. Edit/cancel take the exclusive lock only when no payment lease is live.
  // Both checks sit in one single-document update, so the two kinds can never overlap.
  const locked = input.mode === "payment"
    ? await CollectionModel.findOneAndUpdate(stateFilter, { $push: { paymentLeases: lease } }, { returnDocument: "after" }).lean()
    : await CollectionModel.findOneAndUpdate(
        { ...stateFilter, paymentLeases: { $not: { $elemMatch: { leaseExpiresAt: { $gt: now } } } } },
        { $set: { mutationLock: lease } },
        { returnDocument: "after" }
      ).lean();
  if (locked) return { ok: true, token };

  const latest = await CollectionModel.findOne({ _id: input.collectionId, groupId: input.groupId }, { status: 1 }).lean();
  if (!latest) return { ok: false, status: 404, error: "ไม่พบรายการเก็บเงิน" };
  if (latest.status === "cancelled" && input.mode === "payment") {
    return { ok: false, status: 409, error: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถทำรายการได้" };
  }
  if (latest.status !== collection.status) {
    return { ok: false, status: 409, error: "สถานะรายการเพิ่งเปลี่ยน กรุณารีเฟรชหน้า" };
  }
  return { ok: false, status: 409, error: "รายการนี้กำลังถูกแก้ไขอยู่ กรุณาลองใหม่อีกครั้ง" };
}

export async function renewCollectionMutationLock(input: {
  collectionId: Types.ObjectId | string;
  groupId: Types.ObjectId | string;
  token: Types.ObjectId | string;
}): Promise<boolean> {
  await dbConnect();
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + LOCK_LEASE_MS);
  const exclusive = await CollectionModel.updateOne(
    {
      _id: input.collectionId,
      groupId: input.groupId,
      "mutationLock.token": input.token,
      "mutationLock.leaseExpiresAt": { $gt: now },
    },
    { $set: { "mutationLock.leaseExpiresAt": leaseExpiresAt } }
  );
  if (exclusive.modifiedCount === 1) return true;
  const shared = await CollectionModel.updateOne(
    {
      _id: input.collectionId,
      groupId: input.groupId,
      paymentLeases: { $elemMatch: { token: input.token, leaseExpiresAt: { $gt: now } } },
    },
    { $set: { "paymentLeases.$.leaseExpiresAt": leaseExpiresAt } }
  );
  return shared.modifiedCount === 1;
}

export async function releaseCollectionMutationLock(input: {
  collectionId: Types.ObjectId | string;
  groupId: Types.ObjectId | string;
  token: Types.ObjectId | string;
}): Promise<void> {
  await Promise.all([
    CollectionModel.updateOne(
      { _id: input.collectionId, groupId: input.groupId, "mutationLock.token": input.token },
      { $set: { mutationLock: null } }
    ),
    CollectionModel.updateOne(
      { _id: input.collectionId, groupId: input.groupId },
      { $pull: { paymentLeases: { token: input.token } } }
    ),
  ]);
}
