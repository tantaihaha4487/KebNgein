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
 * Writes a MemberBalanceLedger entry — the source of truth for balance — and
 * only then updates the User.balanceSatang cache (AGENTS.md: "the ledger/
 * source-of-truth write happens first; cached fields are treated as
 * recomputable from the ledger, never as the only copy of the truth"). No
 * multi-document transactions are available, so this is a best-effort
 * sequenced pair, not atomic — `recomputeUserBalance` exists to repair the
 * cache from the ledger if the two ever drift.
 */
export async function writeLedgerEntry(input: WriteLedgerEntryInput): Promise<number> {
  await dbConnect();

  const user = await UserModel.findById(input.userId);
  if (!user) throw new Error(`writeLedgerEntry: user ${input.userId} not found`);

  const balanceAfterSatang = user.balanceSatang + input.amountDeltaSatang;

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

  user.balanceSatang = balanceAfterSatang;
  await user.save();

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
