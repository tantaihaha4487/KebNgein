import { dbConnect } from "@/lib/db/connect";
import { APPROVED_SLIP_TRANSACTION_INDEX, PaymentModel } from "@/lib/db/models/payment.model";
import { SlipSubmissionModel } from "@/lib/db/models/slip-submission.model";
import { downloadSlipFile } from "@/lib/storage/gridfs";
import { SLIP_MAX_SIZE_BYTES } from "@/lib/constants";
import type { Types } from "mongoose";
import { slipTransactionKey, type SlipTransaction } from "./slip-transaction";

let indexReady: Promise<string> | undefined;

export async function ensureApprovedSlipTransactionIndex() {
  await dbConnect();
  indexReady ??= PaymentModel.collection.createIndex(
    { approvedSlipTransactionKey: 1 },
    APPROVED_SLIP_TRANSACTION_INDEX,
  ).catch((error) => {
    indexReady = undefined;
    throw error;
  });
  await indexReady;
}

// System-wide duplicate checks expose only matching keys supplied by the caller.
export async function findUsedSlipTransactionKeys(keys: string[]): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const payments = await PaymentModel.find(
    { approvedSlipTransactionKey: { $in: [...new Set(keys)], $type: "string" } },
    { _id: 0, approvedSlipTransactionKey: 1 },
  ).collation({ locale: "simple" }).lean();
  return new Set(payments.flatMap((payment) => payment.approvedSlipTransactionKey ?? []));
}

// A mistyped bank code (or a slip printed with the receiving bank) yields a different key
// for the same transfer, so the unique index alone cannot catch it. Return the keys of the
// supplied transactions whose reference is already claimed under a different bank code.
// Like findUsedSlipTransactionKeys, this exposes only facts about the caller's own keys.
export async function findReferencesUsedWithOtherBank(transactions: SlipTransaction[]): Promise<Set<string>> {
  if (transactions.length === 0) return new Set();
  const claimed = await PaymentModel.find(
    {
      "slipTransactionReview.referenceId": { $in: [...new Set(transactions.map((t) => t.referenceId))] },
      approvedSlipTransactionKey: { $type: "string" },
    },
    { _id: 0, approvedSlipTransactionKey: 1, "slipTransactionReview.referenceId": 1 },
  ).collation({ locale: "simple" }).lean();
  const keysByReference = new Map<string, Set<string>>();
  for (const payment of claimed) {
    const reference = payment.slipTransactionReview?.referenceId;
    if (!reference || !payment.approvedSlipTransactionKey) continue;
    const keys = keysByReference.get(reference) ?? new Set<string>();
    keys.add(payment.approvedSlipTransactionKey);
    keysByReference.set(reference, keys);
  }
  const flagged = new Set<string>();
  for (const transaction of transactions) {
    const key = slipTransactionKey(transaction);
    const keys = keysByReference.get(transaction.referenceId);
    if (keys && [...keys].some((other) => other !== key)) flagged.add(key);
  }
  return flagged;
}

export async function isReferenceUsedWithOtherBank(transaction: SlipTransaction): Promise<boolean> {
  return (await findReferencesUsedWithOtherBank([transaction])).size > 0;
}

/**
 * Slips uploaded before QR reading have no `qrTransaction` field. Decode those from GridFS
 * once and cache the result (including "unreadable" as null) on the slip, scoped by its
 * cohort, so later page views and approvals do not decode the same file again. A scan that
 * could not run is reported as null for this request but not cached.
 */
type StoredSlip = {
  _id?: Types.ObjectId;
  groupId?: Types.ObjectId;
  qrTransaction?: SlipTransaction | null;
  gridfsFileId: Types.ObjectId;
  fileSize: number;
};

/** Like readSlipQrTransaction without caching; `undefined` means the scan could not run. */
export async function decodeStoredSlip(
  slip: StoredSlip,
  options?: { recheckNull?: boolean },
): Promise<SlipTransaction | null | undefined> {
  if (slip.qrTransaction !== undefined && !(options?.recheckNull && slip.qrTransaction === null)) {
    return slip.qrTransaction;
  }
  if (slip.fileSize > SLIP_MAX_SIZE_BYTES) return null;
  const file = await downloadSlipFile(slip.gridfsFileId);
  if (!file || file.buffer.length > SLIP_MAX_SIZE_BYTES) return null;
  const { decodeSlipTransaction } = await import("./decode-slip-transaction");
  return decodeSlipTransaction(file.buffer);
}

export async function readSlipQrTransaction(slip: StoredSlip): Promise<SlipTransaction | null> {
  if (slip.qrTransaction !== undefined) return slip.qrTransaction;
  const transaction = await decodeStoredSlip(slip);
  if (transaction === undefined) return null;
  if (slip._id && slip.groupId) {
    await SlipSubmissionModel.updateOne(
      { _id: slip._id, groupId: slip.groupId, qrTransaction: { $exists: false } },
      { $set: { qrTransaction: transaction } },
      { timestamps: false },
    );
  }
  return transaction;
}
