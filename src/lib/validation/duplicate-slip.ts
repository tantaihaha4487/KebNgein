import { dbConnect } from "@/lib/db/connect";
import { SlipSubmissionModel } from "@/lib/db/models";

export type DuplicateWarning = {
  imageHash: boolean;
  referenceId: boolean;
};

export type ActiveQrDuplicateMatch = {
  slipSubmissionId: string;
  groupId: string;
  paymentId: string;
};

/**
 * Global (cross-cohort) check for an active/approved BOT Mini-QR transaction reference.
 * Excludes rejected and superseded submissions (`isActiveForDedup: false`) so members can
 * legitimately resubmit a valid slip after an admin rejection or replacement.
 */
export async function findActiveDuplicateQrSlip(
  sendingBank: string,
  transRef: string,
  excludeSlipSubmissionId?: string
): Promise<ActiveQrDuplicateMatch | null> {
  await dbConnect();
  const match = await SlipSubmissionModel.findOne(
    {
      qrSendingBank: sendingBank,
      qrTransRef: transRef,
      isActiveForDedup: true,
      ...(excludeSlipSubmissionId ? { _id: { $ne: excludeSlipSubmissionId } } : {}),
    },
    { _id: 1, groupId: 1, paymentId: 1 }
  ).lean();

  if (!match) return null;
  return {
    slipSubmissionId: String(match._id),
    groupId: String(match.groupId),
    paymentId: String(match.paymentId),
  };
}

/**
 * Requirement §16.6: detect possible duplicate slips by exact image hash or OCR reference ID
 * matching any OTHER slip submission in the system (any member, any payment). Never blocks
 * submission or auto-rejects — this only sets warning flags for the admin review UI.
 */
export async function detectDuplicateSlip(
  groupId: string,
  fileHash: string,
  referenceId: string | null,
  excludeSlipSubmissionId?: string
): Promise<DuplicateWarning> {
  await dbConnect();

  const excludeFilter = excludeSlipSubmissionId ? { _id: { $ne: excludeSlipSubmissionId } } : {};

  const [hashMatch, referenceMatch] = await Promise.all([
    SlipSubmissionModel.exists({ groupId, fileHash, ...excludeFilter }),
    referenceId
      ? SlipSubmissionModel.exists({ groupId, ocrExtractedReferenceId: referenceId, ...excludeFilter })
      : Promise.resolve(null),
  ]);

  return {
    imageHash: hashMatch != null,
    referenceId: referenceMatch != null,
  };
}
