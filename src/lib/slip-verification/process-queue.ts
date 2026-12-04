import { decodeSlipQr } from "@/lib/billing/decode-slip-transaction";
import { getCohortById } from "@/lib/cohorts";
import { SLIP_MAX_SIZE_BYTES } from "@/lib/constants";
import { dbConnect } from "@/lib/db/connect";
import { PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { getSettings } from "@/lib/settings/get-settings";
import { downloadSlipFile } from "@/lib/storage/gridfs";
import type { ProviderDeps } from "./providers";
import {
  SUPPORTED_ACTIVE_SLIP_PROVIDERS,
  type ActiveExternalSlipProvider,
  type ExternalSlipVerificationData,
} from "./types";
import { verifySlipExternally } from "./verify-slip";

export const EXTERNAL_VERIFY_BATCH_SIZE = 10;
export const EXTERNAL_VERIFY_LEASE_MS = 60_000;
export const EXTERNAL_VERIFY_MAX_ATTEMPTS = 3;
export const EXTERNAL_VERIFY_RETRY_DELAY_MS = 2 * 60_000;

export type ProcessExternalVerificationOptions = {
  limit?: number;
  now?: Date;
  deps?: ProviderDeps;
};

export type ProcessExternalVerificationResult = {
  processed: number;
  deferred: number;
  skipped: number;
};

function isRetryableResult(result: ExternalSlipVerificationData): boolean {
  return (
    result.status === "timeout" ||
    (result.status === "api_error" && result.errorCode === "network_error")
  );
}

export async function processPendingExternalVerifications(
  options: ProcessExternalVerificationOptions = {},
): Promise<ProcessExternalVerificationResult> {
  await dbConnect();
  const limit = options.limit ?? EXTERNAL_VERIFY_BATCH_SIZE;
  const now = options.now ?? new Date();
  const settings = await getSettings();
  const rawProvider = settings.slipVerification?.provider;
  const enabledProvider =
    typeof rawProvider === "string" &&
    (SUPPORTED_ACTIVE_SLIP_PROVIDERS as readonly string[]).includes(rawProvider)
      ? (rawProvider as ActiveExternalSlipProvider)
      : null;

  let processed = 0;
  let deferred = 0;
  let skipped = 0;

  for (let i = 0; i < limit; i++) {
    const claimed = await SlipSubmissionModel.findOneAndUpdate(
      {
        "pendingExternalVerification.nextAttemptAt": { $lte: now },
        $or: [
          { "pendingExternalVerification.leaseUntil": null },
          { "pendingExternalVerification.leaseUntil": { $lte: now } },
        ],
      },
      {
        $set: {
          "pendingExternalVerification.leaseUntil": new Date(now.getTime() + EXTERNAL_VERIFY_LEASE_MS),
        },
        $inc: { "pendingExternalVerification.attempts": 1 },
      },
      {
        sort: { "pendingExternalVerification.nextAttemptAt": 1, _id: 1 },
        returnDocument: "after",
        projection: {
          groupId: 1,
          paymentId: 1,
          gridfsFileId: 1,
          fileSize: 1,
          qrTransaction: 1,
          supersededAt: 1,
          pendingExternalVerification: 1,
        },
      },
    ).lean();

    if (!claimed) break;

    const slipScope = { _id: claimed._id, groupId: claimed.groupId };
    const attempts = claimed.pendingExternalVerification?.attempts ?? 1;

    try {
      if (!enabledProvider || claimed.supersededAt != null) {
        await SlipSubmissionModel.updateOne(slipScope, { $unset: { pendingExternalVerification: 1 } });
        skipped++;
        continue;
      }

      const payment = await PaymentModel.findOne(
        { _id: claimed.paymentId, groupId: claimed.groupId },
        { status: 1, activeSlipSubmissionId: 1, netAmountDueSatang: 1 },
      ).lean();

      if (
        !payment ||
        payment.status !== "pending_review" ||
        String(payment.activeSlipSubmissionId) !== String(claimed._id)
      ) {
        await SlipSubmissionModel.updateOne(slipScope, { $unset: { pendingExternalVerification: 1 } });
        skipped++;
        continue;
      }

      const file =
        claimed.fileSize <= SLIP_MAX_SIZE_BYTES ? await downloadSlipFile(claimed.gridfsFileId) : null;
      if (!file || file.buffer.length > SLIP_MAX_SIZE_BYTES) {
        await SlipSubmissionModel.updateOne(slipScope, {
          $set: {
            externalVerification: {
              provider: enabledProvider,
              status: "api_error",
              checkedAt: now,
              verifiedAmountSatang: null,
              receiverName: null,
              receiverAccount: null,
              senderName: null,
              sendingBank: null,
              receivingBank: null,
              transRef: null,
              transDateTime: null,
              amountMatch: "unavailable",
              receiverMatch: "unavailable",
              errorCode: "file_unavailable",
              errorMessage: "Slip image file could not be loaded",
            },
          },
          $unset: { pendingExternalVerification: 1 },
        });
        processed++;
        continue;
      }

      const [decodedQr, cohort] = await Promise.all([
        decodeSlipQr(file.buffer),
        getCohortById(claimed.groupId),
      ]);

      const result = await verifySlipExternally({
        settings: settings.slipVerification,
        rawQrPayload: decodedQr?.rawPayload ?? null,
        qrTransaction: decodedQr?.transaction ?? claimed.qrTransaction ?? null,
        expectedAmountSatang: payment.netAmountDueSatang,
        cohortSettings: cohort?.settings,
        deps: options.deps,
      });

      if (!result) {
        await SlipSubmissionModel.updateOne(slipScope, { $unset: { pendingExternalVerification: 1 } });
        skipped++;
        continue;
      }

      const qrBackfill =
        claimed.qrTransaction === undefined && decodedQr !== undefined
          ? { qrTransaction: decodedQr ? decodedQr.transaction : null }
          : {};

      if (isRetryableResult(result) && attempts < EXTERNAL_VERIFY_MAX_ATTEMPTS) {
        await SlipSubmissionModel.updateOne(slipScope, {
          $set: {
            externalVerification: result,
            "pendingExternalVerification.leaseUntil": null,
            "pendingExternalVerification.nextAttemptAt": new Date(
              now.getTime() + EXTERNAL_VERIFY_RETRY_DELAY_MS,
            ),
            ...qrBackfill,
          },
        });
        deferred++;
      } else {
        await SlipSubmissionModel.updateOne(slipScope, {
          $set: {
            externalVerification: result,
            ...qrBackfill,
          },
          $unset: { pendingExternalVerification: 1 },
        });
        processed++;
      }
    } catch {
      if (attempts < EXTERNAL_VERIFY_MAX_ATTEMPTS) {
        await SlipSubmissionModel.updateOne(slipScope, {
          $set: {
            "pendingExternalVerification.leaseUntil": null,
            "pendingExternalVerification.nextAttemptAt": new Date(
              now.getTime() + EXTERNAL_VERIFY_RETRY_DELAY_MS,
            ),
          },
        }).catch(() => undefined);
        deferred++;
      } else {
        await SlipSubmissionModel.updateOne(slipScope, {
          $unset: { pendingExternalVerification: 1 },
        }).catch(() => undefined);
        processed++;
      }
    }
  }

  return { processed, deferred, skipped };
}
