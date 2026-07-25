import mongoose, { type Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { MemberBalanceLedgerModel, UserModel } from "@/lib/db/models";
import type { BalanceSourceType } from "@/lib/constants";

export type WriteLedgerEntryInput = {
  userId: Types.ObjectId | string;
  studentRecordId: Types.ObjectId | string;
  sourceType: BalanceSourceType;
  amountDeltaSatang: number;
  collectionId?: Types.ObjectId | string | null;
  paymentId?: Types.ObjectId | string | null;
  reason?: string | null;
  actorUserId?: Types.ObjectId | string | null;
};

/**
 * Updates the User.balanceSatang cache via an atomic `$inc`, then writes the
 * matching MemberBalanceLedger entry (the source of truth for balance) using
 * the atomic update's own return value. No multi-document transactions are
 * available, so this can't be a single atomic pair — but the cache update
 * itself must be atomic (not read-then-`save()`) or concurrent callers for
 * the same user (e.g. a cron-driven collection auto-consuming credit racing
 * an admin adjustment) can read the same stale value and the second write
 * silently clobbers the first delta. `recomputeUserBalance` exists to repair
 * the cache from the ledger if the two ever drift (e.g. a crash between the
 * two writes here).
 */
export async function writeLedgerEntry(input: WriteLedgerEntryInput): Promise<number> {
  await dbConnect();

  const updatedUser = await UserModel.findByIdAndUpdate(
    input.userId,
    { $inc: { balanceSatang: input.amountDeltaSatang } },
    { returnDocument: "after" }
  );
  if (!updatedUser) throw new Error(`writeLedgerEntry: user ${input.userId} not found`);

  const balanceAfterSatang = updatedUser.balanceSatang;

  await MemberBalanceLedgerModel.create({
    userId: input.userId,
    studentRecordId: input.studentRecordId,
    sourceType: input.sourceType,
    collectionId: input.collectionId ?? null,
    paymentId: input.paymentId ?? null,
    amountDeltaSatang: input.amountDeltaSatang,
    balanceAfterSatang,
    reason: input.reason ?? null,
    actorUserId: input.actorUserId ?? null,
  });

  return balanceAfterSatang;
}

/** Repairs User.balanceSatang by summing the full ledger — the cache is always recomputable, never authoritative. */
export async function recomputeUserBalance(userId: Types.ObjectId | string): Promise<number> {
  await dbConnect();

  const objectId = typeof userId === "string" ? new mongoose.Types.ObjectId(userId) : userId;
  const [result] = await MemberBalanceLedgerModel.aggregate<{ total: number }>([
    { $match: { userId: objectId } },
    { $group: { _id: null, total: { $sum: "$amountDeltaSatang" } } },
  ]);

  const total = result?.total ?? 0;
  await UserModel.findByIdAndUpdate(userId, { $set: { balanceSatang: total } });
  return total;
}
