import mongoose, { type Types } from "mongoose";
import { dbConnect } from "@/lib/db/connect";
import { MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
import type { BalanceSourceType } from "@/lib/constants";
import { computeBalanceApplication } from "@/lib/billing/apply-balance";
import { isDuplicateKeyError } from "@/lib/db/duplicate-key-error";

export type WriteLedgerEntryInput = {
  userId: Types.ObjectId | string;
  studentRecordId: Types.ObjectId | string;
  sourceType: BalanceSourceType;
  amountDeltaSatang: number;
  collectionId?: Types.ObjectId | string | null;
  paymentId?: Types.ObjectId | string | null;
  reason?: string | null;
  actorUserId?: Types.ObjectId | string | null;
  /** Stable id for a logical operation that may be retried after a crash. */
  operationId?: Types.ObjectId | string;
};

type BalanceGuard = { requireBalanceAtLeastSatang?: number; requireBalanceEqualsSatang?: number };
const MAX_ATTEMPTS = 64;

function revisionFilter(revision: number) {
  // Existing users predate this field; no data migration is necessary.
  return revision === 0
    ? { $or: [{ balanceRevision: 0 }, { balanceRevision: { $exists: false } }] }
    : { balanceRevision: revision };
}

/**
 * Complete a journaled cache update before allowing the next balance writer.
 * The journal and $inc live on the same User document, so neither can happen alone.
 * The ledger id makes concurrent recovery and crash-after-insert recovery idempotent.
 */
export async function recoverPendingBalanceEntry(userId: Types.ObjectId | string): Promise<void> {
  await dbConnect();
  const user = await UserModel.findById(userId, { balanceSatang: 1, pendingBalanceEntry: 1 }).lean();
  const pending = user?.pendingBalanceEntry;
  if (!user || !pending) return;
  const row = {
    userId: user._id,
    studentRecordId: pending.studentRecordId,
    sourceType: pending.sourceType,
    amountDeltaSatang: pending.amountDeltaSatang,
    balanceAfterSatang: user.balanceSatang,
    collectionId: pending.collectionId,
    paymentId: pending.paymentId,
    reason: pending.reason,
    actorUserId: pending.actorUserId,
  };
  // A zero-balance initialization still needs durable completion, but creates
  // no zero-value financial history row.
  if (!pending.initializationPaymentId || pending.amountDeltaSatang !== 0) {
    try {
      await MemberBalanceLedgerModel.updateOne(
        { _id: pending.ledgerId }, { $setOnInsert: row }, { upsert: true }
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
    }
    const stored = await MemberBalanceLedgerModel.findById(pending.ledgerId).lean();
    if (!stored || String(stored.userId) !== String(user._id) ||
        stored.amountDeltaSatang !== pending.amountDeltaSatang ||
        stored.balanceAfterSatang !== user.balanceSatang ||
        stored.sourceType !== pending.sourceType ||
        String(stored.studentRecordId) !== String(pending.studentRecordId) ||
        String(stored.paymentId) !== String(pending.paymentId) ||
        String(stored.collectionId) !== String(pending.collectionId)) {
      throw new Error("Balance operation conflicts with an existing ledger row");
    }
  }
  if (pending.initializationPaymentId) {
    const payment = await PaymentModel.findById(pending.initializationPaymentId).lean();
    if (!payment || String(payment.userId) !== String(user._id)) throw new Error("Initialization payment not found");
    const balanceAppliedSatang = -pending.amountDeltaSatang;
    const netAmountDueSatang = payment.originalAmountSatang + pending.amountDeltaSatang;
    if (payment.balanceInitializationPending) {
      await PaymentModel.updateOne(
        { _id: payment._id, userId: user._id, balanceInitializationPending: true },
        { $set: {
          balanceAppliedSatang, netAmountDueSatang,
          status: netAmountDueSatang <= 0 ? "paid_by_credit" : "unpaid",
          balanceInitializationPending: false,
        } }
      );
    }
  }
  // Another recovery may already have cleared this journal. Never clear its successor.
  await UserModel.updateOne(
    { _id: user._id, "pendingBalanceEntry.ledgerId": pending.ledgerId },
    { $set: { pendingBalanceEntry: null } }
  );
}

async function applyEntry(input: WriteLedgerEntryInput, guard: BalanceGuard, initialization?: { paymentId: Types.ObjectId; originalAmountSatang: number }): Promise<number | null> {
  if (!Number.isSafeInteger(input.amountDeltaSatang)) throw new Error("Balance delta must be integer satang");
  for (const value of [guard.requireBalanceAtLeastSatang, guard.requireBalanceEqualsSatang]) {
    if (value !== undefined && !Number.isSafeInteger(value)) throw new Error("Balance guard must be integer satang");
  }
  await dbConnect();
  const ledgerId = input.operationId ? new mongoose.Types.ObjectId(String(input.operationId)) : new mongoose.Types.ObjectId();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await recoverPendingBalanceEntry(input.userId);
    const snapshot = await UserModel.findById(input.userId, {
      balanceSatang: 1, balanceRevision: 1, pendingBalanceEntry: 1,
    }).lean();
    if (!snapshot) throw new Error(`Balance user ${input.userId} not found`);
    if (snapshot.pendingBalanceEntry) continue;

    // Read the revision BEFORE this lookup. A concurrent completion between the
    // lookup and reservation changes the revision and forces another lookup.
    if (initialization) {
      const payment = await PaymentModel.findById(initialization.paymentId).lean();
      if (!payment || String(payment.userId) !== String(input.userId)) throw new Error("Initialization payment not found");
      if (!payment.balanceInitializationPending) return snapshot.balanceSatang;
    }
    const existing = initialization ? null : await MemberBalanceLedgerModel.findById(ledgerId).lean();
    if (existing) {
      if (String(existing.userId) !== String(input.userId) ||
          String(existing.studentRecordId) !== String(input.studentRecordId) ||
          existing.sourceType !== input.sourceType || existing.amountDeltaSatang !== input.amountDeltaSatang ||
          String(existing.paymentId) !== String(input.paymentId ?? null) ||
          String(existing.collectionId) !== String(input.collectionId ?? null)) {
        throw new Error("Balance operation id was reused for different input");
      }
      return existing.balanceAfterSatang;
    }
    if (guard.requireBalanceAtLeastSatang !== undefined && snapshot.balanceSatang < guard.requireBalanceAtLeastSatang) return null;
    if (guard.requireBalanceEqualsSatang !== undefined && snapshot.balanceSatang !== guard.requireBalanceEqualsSatang) return null;
    const application = initialization
      ? computeBalanceApplication(initialization.originalAmountSatang, snapshot.balanceSatang)
      : null;
    if (application && !Number.isSafeInteger(application.netAmountDueSatang)) throw new Error("Payment exceeds safe integer satang");
    const amountDeltaSatang = application ? -application.balanceAppliedSatang : input.amountDeltaSatang;
    if (!Number.isSafeInteger(snapshot.balanceSatang + amountDeltaSatang)) throw new Error("Balance exceeds safe integer satang");

    const reserved = await UserModel.findOneAndUpdate(
      { _id: snapshot._id, pendingBalanceEntry: null, ...revisionFilter(snapshot.balanceRevision ?? 0) },
      {
        $inc: { balanceSatang: amountDeltaSatang, balanceRevision: 1 },
        $set: { pendingBalanceEntry: {
          ledgerId, studentRecordId: input.studentRecordId,
          sourceType: input.sourceType, amountDeltaSatang,
          initializationPaymentId: initialization?.paymentId ?? null,
          collectionId: input.collectionId ?? null, paymentId: input.paymentId ?? null,
          reason: input.reason ?? null, actorUserId: input.actorUserId ?? null,
        } },
      },
      { returnDocument: "after" }
    );
    if (!reserved) continue;
    await recoverPendingBalanceEntry(input.userId);
    return reserved.balanceSatang;
  }
  throw new Error("Balance is busy; retry the operation");
}

/** Atomic cache-first delta with a recoverable, idempotent ledger journal. */
export async function writeLedgerEntry(input: WriteLedgerEntryInput): Promise<number> {
  const result = await applyEntry(input, {});
  if (result === null) throw new Error("Unexpected balance guard failure");
  return result;
}

/** Guards and delta are committed in one User-document compare-and-swap. */
export async function tryWriteLedgerEntry(
  input: WriteLedgerEntryInput & ({ requireBalanceAtLeastSatang: number; requireBalanceEqualsSatang?: number } | { requireBalanceEqualsSatang: number; requireBalanceAtLeastSatang?: number })
): Promise<number | null> {
  return applyEntry(input, input);
}

/** Finish a newly created payment while the same journal serializes its credit/debt consumption. */
export async function initializePaymentBalance(paymentId: Types.ObjectId | string): Promise<void> {
  await dbConnect();
  const payment = await PaymentModel.findById(paymentId).lean();
  if (!payment) return;
  await recoverPendingBalanceEntry(payment.userId);
  if (!payment.balanceInitializationPending) return;
  await applyEntry({
    userId: payment.userId, studentRecordId: payment.studentRecordId,
    sourceType: "credit_applied", amountDeltaSatang: 0,
    collectionId: payment.collectionId, paymentId: payment._id,
    operationId: payment._id, reason: "นำยอดคงเหลือมาใช้กับรายการเก็บเงิน",
  }, {}, { paymentId: payment._id, originalAmountSatang: payment.originalAmountSatang });
}

/** Repair a stable ledger snapshot; never overwrite a concurrent reservation. */
export async function recomputeUserBalance(userId: Types.ObjectId | string): Promise<number> {
  await dbConnect();
  const objectId = new mongoose.Types.ObjectId(String(userId));
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    await recoverPendingBalanceEntry(userId);
    const snapshot = await UserModel.findById(userId, { balanceRevision: 1, pendingBalanceEntry: 1 }).lean();
    if (!snapshot) throw new Error(`Balance user ${userId} not found`);
    if (snapshot.pendingBalanceEntry) continue;
    const [result] = await MemberBalanceLedgerModel.aggregate<{ total: number }>([
      { $match: { userId: objectId } },
      { $group: { _id: null, total: { $sum: "$amountDeltaSatang" } } },
    ]);
    const total = result?.total ?? 0;
    if (!Number.isSafeInteger(total)) throw new Error("Ledger total exceeds safe integer satang");
    const repaired = await UserModel.findOneAndUpdate(
      { _id: objectId, pendingBalanceEntry: null, ...revisionFilter(snapshot.balanceRevision ?? 0) },
      { $set: { balanceSatang: total }, $inc: { balanceRevision: 1 } },
      { returnDocument: "after" }
    );
    if (repaired) return total;
  }
  throw new Error("Balance is busy; retry the repair");
}
