import { dbConnect } from "@/lib/db/connect";
import { SlipSubmissionModel } from "@/lib/db/models";

export type DuplicateWarning = {
  imageHash: boolean;
  referenceId: boolean;
};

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
