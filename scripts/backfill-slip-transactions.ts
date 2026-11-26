import mongoose, { type Types } from "mongoose";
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

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--apply")) {
    throw new Error("Usage: bun run db:backfill-slip-transactions [--apply]");
  }
  const apply = args[0] === "--apply";
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not set");

  // A dry run must also avoid Mongoose's implicit collection and index creation.
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 8000 });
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

  const summary = {
    mode: apply ? "apply" : "dry-run",
    scanned: 0,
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

    const decoded = await decodeStoredSlip(slip);
    if (decoded === undefined) {
      // Not "unreadable": the scan itself failed. Leave the slip unset so a rerun retries it.
      summary.scanFailed++;
      continue;
    }
    const transaction = decoded;
    if (apply && slip.qrTransaction === undefined) {
      await SlipSubmissionModel.updateOne(
        { _id: slip._id, paymentId: payment._id, groupId: payment.groupId, qrTransaction: { $exists: false } },
        { $set: { qrTransaction: transaction } },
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
      console.log(JSON.stringify({ paymentId: String(payment._id), firstPaymentId }));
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
  console.log(JSON.stringify(summary));
}

main()
  .catch((error: unknown) => {
    // Operators need the message to fix the problem and rerun. Redact any connection
    // string a driver error might echo, since it can carry database credentials.
    const detail = error instanceof Error
      ? `${error.name}: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, "<redacted-uri>")}`
      : "Unknown error";
    console.error(`Slip transaction backfill did not finish. ${detail}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
