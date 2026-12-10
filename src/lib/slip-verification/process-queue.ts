import crypto from "node:crypto";
import { decodeSlipQr } from "@/lib/billing/decode-slip-transaction";
import { getCohortById } from "@/lib/cohorts";
import { SLIP_MAX_SIZE_BYTES } from "@/lib/constants";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { resolveCollectionPaymentDestination } from "@/lib/payment-destination/resolve";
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
  now?: Date | (() => Date);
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

async function discardClaimedJob(filter: Record<string, unknown>): Promise<boolean> {
  const pendingRes = await SlipSubmissionModel.updateOne(
    { ...filter, "externalVerification.status": "pending" },
    { $unset: { pendingExternalVerification: 1, externalVerification: 1 } },
  );
  if (pendingRes.matchedCount > 0) {
    return true;
  }
  const fallbackRes = await SlipSubmissionModel.updateOne(
    { ...filter, "externalVerification.status": { $ne: "pending" } },
    { $unset: { pendingExternalVerification: 1 } },
  );
  return fallbackRes.matchedCount > 0;
}

export async function processPendingExternalVerifications(
  options: ProcessExternalVerificationOptions = {},
): Promise<ProcessExternalVerificationResult> {
  await dbConnect();
  const limit = options.limit ?? EXTERNAL_VERIFY_BATCH_SIZE;
  const getNow = (): Date =>
    typeof options.now === "function" ? options.now() : (options.now ?? new Date());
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
    const claimTime = getNow();
    const claimToken = crypto.randomUUID();
    const claimed = await SlipSubmissionModel.findOneAndUpdate(
      {
        "pendingExternalVerification.nextAttemptAt": { $lte: claimTime },
        $or: [
          { "pendingExternalVerification.leaseUntil": null },
          { "pendingExternalVerification.leaseUntil": { $lte: claimTime } },
        ],
      },
      {
        $set: {
          "pendingExternalVerification.leaseUntil": new Date(
            claimTime.getTime() + EXTERNAL_VERIFY_LEASE_MS,
          ),
          "pendingExternalVerification.claimToken": claimToken,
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

    const claimedFilter = {
      _id: claimed._id,
      groupId: claimed.groupId,
      "pendingExternalVerification.claimToken": claimToken,
    };
    const attempts = claimed.pendingExternalVerification?.attempts ?? 1;

    try {
      if (!enabledProvider || claimed.supersededAt != null) {
        if (await discardClaimedJob(claimedFilter)) skipped++;
        continue;
      }

      const payment = await PaymentModel.findOne(
        { _id: claimed.paymentId, groupId: claimed.groupId },
        { status: 1, activeSlipSubmissionId: 1, netAmountDueSatang: 1, collectionId: 1 },
      ).lean();

      if (
        !payment ||
        payment.status !== "pending_review" ||
        String(payment.activeSlipSubmissionId) !== String(claimed._id)
      ) {
        if (await discardClaimedJob(claimedFilter)) skipped++;
        continue;
      }

      const file =
        claimed.fileSize <= SLIP_MAX_SIZE_BYTES ? await downloadSlipFile(claimed.gridfsFileId) : null;
      if (!file || file.buffer.length > SLIP_MAX_SIZE_BYTES) {
        const res = await SlipSubmissionModel.updateOne(claimedFilter, {
          $set: {
            externalVerification: {
              provider: enabledProvider,
              status: "api_error",
              checkedAt: getNow(),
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
        if (res.matchedCount > 0) processed++;
        continue;
      }

      const [decodedQr, cohort, collection] = await Promise.all([
        decodeSlipQr(file.buffer),
        getCohortById(claimed.groupId),
        CollectionModel.findOne({ _id: payment.collectionId, groupId: claimed.groupId }, { paymentDestination: 1 }).lean(),
      ]);

      const result = await verifySlipExternally({
        settings: settings.slipVerification,
        rawQrPayload: decodedQr?.rawPayload ?? null,
        qrTransaction: decodedQr?.transaction ?? claimed.qrTransaction ?? null,
        expectedAmountSatang: payment.netAmountDueSatang,
        cohortSettings: resolveCollectionPaymentDestination(collection ?? {}, cohort?.settings ?? {}),
        deps: options.deps,
      });

      if (!result) {
        if (await discardClaimedJob(claimedFilter)) skipped++;
        continue;
      }

      const qrBackfill =
        claimed.qrTransaction === undefined && decodedQr !== undefined
          ? { qrTransaction: decodedQr ? decodedQr.transaction : null }
          : {};

      if (isRetryableResult(result) && attempts < EXTERNAL_VERIFY_MAX_ATTEMPTS) {
        const writeTime = getNow();
        const res = await SlipSubmissionModel.updateOne(claimedFilter, {
          $set: {
            externalVerification: result,
            "pendingExternalVerification.leaseUntil": null,
            "pendingExternalVerification.claimToken": null,
            "pendingExternalVerification.nextAttemptAt": new Date(
              writeTime.getTime() + EXTERNAL_VERIFY_RETRY_DELAY_MS,
            ),
            ...qrBackfill,
          },
        });
        if (res.matchedCount > 0) deferred++;
      } else {
        const res = await SlipSubmissionModel.updateOne(claimedFilter, {
          $set: {
            externalVerification: result,
            ...qrBackfill,
          },
          $unset: { pendingExternalVerification: 1 },
        });
        if (res.matchedCount > 0) processed++;
      }
    } catch {
      if (attempts < EXTERNAL_VERIFY_MAX_ATTEMPTS) {
        const writeTime = getNow();
        const res = await SlipSubmissionModel.updateOne(claimedFilter, {
          $set: {
            "pendingExternalVerification.leaseUntil": null,
            "pendingExternalVerification.claimToken": null,
            "pendingExternalVerification.nextAttemptAt": new Date(
              writeTime.getTime() + EXTERNAL_VERIFY_RETRY_DELAY_MS,
            ),
          },
        }).catch(() => ({ matchedCount: 0 }));
        if (res.matchedCount > 0) deferred++;
      } else if (!enabledProvider) {
        if (await discardClaimedJob(claimedFilter).catch(() => false)) {
          skipped++;
        }
      } else {
        let errorRes: { matchedCount: number } | null = null;
        try {
          errorRes = await SlipSubmissionModel.updateOne(
            { ...claimedFilter, "externalVerification.status": "pending" },
            {
              $set: {
                externalVerification: {
                  provider: enabledProvider,
                  status: "api_error",
                  checkedAt: getNow(),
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
                  errorCode: "unexpected_error",
                  errorMessage: "Unexpected error during external verification",
                },
              },
              $unset: { pendingExternalVerification: 1 },
            },
          );
        } catch {
          // Leave pendingExternalVerification intact so the job remains recoverable after lease expiry.
          errorRes = null;
        }
        if (errorRes !== null) {
          if (errorRes.matchedCount > 0) {
            processed++;
          } else {
            try {
              const res = await SlipSubmissionModel.updateOne(
                { ...claimedFilter, "externalVerification.status": { $ne: "pending" } },
                { $unset: { pendingExternalVerification: 1 } },
              );
              if (res.matchedCount > 0) processed++;
            } catch {
              // Leave pendingExternalVerification intact for lease-expiry recovery.
            }
          }
        }
      }
    }
  }

  return { processed, deferred, skipped };
}
