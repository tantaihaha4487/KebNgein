import { type Types } from "mongoose";
import { PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { decodeStoredSlip, ensureApprovedSlipTransactionIndex } from "@/lib/billing/slip-transaction-store";
import { slipTransactionKey } from "@/lib/billing/slip-transaction";

type PaymentRow = {
  _id: Types.ObjectId;
  groupId: Types.ObjectId;
  activeSlipSubmissionId?: Types.ObjectId | null;
  status: "pending_review" | "paid";
  approvedSlipTransactionKey?: string | null;
  slipTransactionReview?: { source: string } | null;
};

export type BackfillOptions = {
  apply: boolean;
  recheckNull: boolean;
};

export type BackfillSummary = {
  mode: "apply" | "dry-run";
  recheckNull: boolean;
  scanned: number;
  recheckedNull: number;
  recoveredFromNull: number;
  readable: number;
  withoutReference: number;
  missingSlip: number;
  scanFailed: number;
  existingKeys: number;
  newKeys: number;
  historicalDuplicates: number;
};

const USAGE_ERROR = "Usage: bun run db:backfill-slip-transactions [--apply] [--recheck-null]";

export function parseBackfillArgs(args: string[]): BackfillOptions {
  let apply = false;
  let recheckNull = false;
  for (const arg of args) {
    if (arg === "--apply") {
      if (apply) throw new Error(USAGE_ERROR);
      apply = true;
    } else if (arg === "--recheck-null") {
      if (recheckNull) throw new Error(USAGE_ERROR);
      recheckNull = true;
    } else {
      throw new Error(USAGE_ERROR);
    }
  }
  return { apply, recheckNull };
}

export async function runSlipTransactionBackfill(
  options: BackfillOptions,
  deps?: {
    decodeSlip?: typeof decodeStoredSlip;
    onDuplicate?: (duplicate: { paymentId: string; firstPaymentId: string }) => void;
  },
): Promise<BackfillSummary> {
  const { apply, recheckNull } = options;
  const decodeSlip = deps?.decodeSlip ?? decodeStoredSlip;

  if (apply) await ensureApprovedSlipTransactionIndex();

  const owners = new Map<string, string>();
  const tracked = PaymentModel.find(
    { approvedSlipTransactionKey: { $type: "string" } },
    { approvedSlipTransactionKey: 1 },
  ).lean().cursor();
  for await (const payment of tracked) {
    if (payment.approvedSlipTransactionKey) {
      owners.set(payment.approvedSlipTransactionKey, String(payment._id));
    }
  }

  const summary: BackfillSummary = {
    mode: apply ? "apply" : "dry-run",
    recheckNull,
    scanned: 0,
    recheckedNull: 0,
    recoveredFromNull: 0,
    readable: 0,
    withoutReference: 0,
    missingSlip: 0,
    scanFailed: 0,
    existingKeys: owners.size,
    newKeys: 0,
    historicalDuplicates: 0,
  };

  const payments = PaymentModel.aggregate<PaymentRow>([
    { $match: { status: { $in: ["paid", "pending_review"] } } },
    { $project: {
      groupId: 1,
      activeSlipSubmissionId: 1,
      status: 1,
      approvedSlipTransactionKey: 1,
      slipTransactionReview: 1,
      approvalTime: { $ifNull: ["$reviewedAt", "$createdAt"] },
    } },
    { $sort: { approvalTime: 1, _id: 1 } },
  ]).allowDiskUse(true).cursor({ batchSize: 50 });

  for await (const payment of payments) {
    summary.scanned++;
    const slip = payment.activeSlipSubmissionId && await SlipSubmissionModel.findOne(
      { _id: payment.activeSlipSubmissionId, paymentId: payment._id, groupId: payment.groupId },
      { qrTransaction: 1, gridfsFileId: 1, fileSize: 1 },
    ).lean();
    if (!slip) {
      summary.missingSlip++;
      continue;
    }

    const shouldRecheckNull = recheckNull && slip.qrTransaction === null;
    if (shouldRecheckNull) summary.recheckedNull++;

    const decoded = await decodeSlip(slip, { recheckNull });
    if (decoded === undefined) {
      // Not "unreadable": the scan itself failed. Leave the slip unset/unchanged so a rerun retries it.
      summary.scanFailed++;
      continue;
    }
    const transaction = decoded;
    if (shouldRecheckNull && transaction) {
      summary.recoveredFromNull++;
    }

    if (apply && slip.qrTransaction === undefined) {
      await SlipSubmissionModel.updateOne(
        { _id: slip._id, paymentId: payment._id, groupId: payment.groupId, qrTransaction: { $exists: false } },
        { $set: { qrTransaction: transaction } },
        { timestamps: false },
      );
    } else if (apply && shouldRecheckNull && transaction) {
      await SlipSubmissionModel.updateOne(
        { _id: slip._id, paymentId: payment._id, groupId: payment.groupId, qrTransaction: null },
        { $set: { qrTransaction: transaction } },
        { timestamps: false },
      );
    }

    if (transaction) summary.readable++;

    if (payment.approvedSlipTransactionKey) continue;
    if (!transaction) {
      summary.withoutReference++;
      continue;
    }
    if (payment.status !== "paid" || payment.slipTransactionReview) continue;

    const key = slipTransactionKey(transaction);
    const firstPaymentId = owners.get(key);
    if (firstPaymentId) {
      summary.historicalDuplicates++;
      deps?.onDuplicate?.({ paymentId: String(payment._id), firstPaymentId });
      continue;
    }
    if (apply) {
      const result = await PaymentModel.updateOne(
        {
          _id: payment._id,
          groupId: payment.groupId,
          status: "paid",
          activeSlipSubmissionId: slip._id,
          approvedSlipTransactionKey: null,
          slipTransactionReview: null,
        },
        { $set: {
          approvedSlipTransactionKey: key,
          slipTransactionReview: { source: "qr", ...transaction },
        } },
        { timestamps: false },
      );
      if (result.matchedCount !== 1) throw new Error("Payment changed during backfill. Pause writes and rerun.");
    }
    owners.set(key, String(payment._id));
    summary.newKeys++;
  }

  return summary;
}
