import { dbConnect } from "@/lib/db/connect";
import { APPROVED_SLIP_TRANSACTION_INDEX, PaymentModel } from "@/lib/db/models/payment.model";
import { downloadSlipFile } from "@/lib/storage/gridfs";
import { SLIP_MAX_SIZE_BYTES } from "@/lib/constants";
import type { Types } from "mongoose";
import type { SlipTransaction } from "./slip-transaction";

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

export async function readSlipQrTransaction(slip: {
  qrTransaction?: SlipTransaction | null;
  gridfsFileId: Types.ObjectId;
  fileSize: number;
}): Promise<SlipTransaction | null> {
  if (slip.qrTransaction !== undefined) return slip.qrTransaction;
  if (slip.fileSize > SLIP_MAX_SIZE_BYTES) return null;
  const file = await downloadSlipFile(slip.gridfsFileId);
  if (!file || file.buffer.length > SLIP_MAX_SIZE_BYTES) return null;
  const { decodeSlipTransaction } = await import("./decode-slip-transaction");
  return decodeSlipTransaction(file.buffer);
}
