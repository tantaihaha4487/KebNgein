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

  await insertLedgerRow(input, updatedUser.balanceSatang);
  return updatedUser.balanceSatang;
}

/**
 * `writeLedgerEntry` with a minimum-balance condition on the `$inc`, returning null instead of
 * applying the delta when the condition fails.
 *
 * The unconditional `$inc` above prevents *lost updates* — two concurrent deltas both land — but
 * it cannot prevent *overspending*, because nothing ties the amount being deducted to the balance
 * that was read to compute it. A member with 100 THB of credit and two open 100 THB payments could
 * apply that credit to both: each request read the same 100, and each compare-and-swap guarded only
 * its own payment row, so both matched and both deducted. Two bills settled from one credit, and a
 * balance of -100.
 *
 * Folding the check into the update's own filter is what closes it — the balance is read and
 * decremented in a single atomic operation, so the loser matches nothing.
 */
export async function tryWriteLedgerEntry(
  input: WriteLedgerEntryInput & { requireBalanceAtLeastSatang: number }
): Promise<number | null> {
  await dbConnect();

  const updatedUser = await UserModel.findOneAndUpdate(
    { _id: input.userId, balanceSatang: { $gte: input.requireBalanceAtLeastSatang } },
    { $inc: { balanceSatang: input.amountDeltaSatang } },
    { returnDocument: "after" }
  );
  if (!updatedUser) return null; // insufficient balance, or another request got there first

  await insertLedgerRow(input, updatedUser.balanceSatang);
  return updatedUser.balanceSatang;
}

async function insertLedgerRow(input: WriteLedgerEntryInput, balanceAfterSatang: number): Promise<void> {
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
