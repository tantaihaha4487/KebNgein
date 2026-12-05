import { apiMemberPaymentsPaymentIdSlipRouteMessages as messages } from "@/i18n/messages/th/payments/api-member";
import { formatMessage } from "@/i18n/format-message";

import { readFormBody, UPLOAD_FORM_OVERHEAD_BYTES } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { paymentRevisionFilter } from "@/lib/db/payment-revision";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel, UserModel } from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";
import { validateSlipFile } from "@/lib/validation/slip-upload";
import { detectDuplicateSlip } from "@/lib/validation/duplicate-slip";
import { decodeSlipQr } from "@/lib/billing/decode-slip-transaction";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";
import { flushSlipUploadEffects } from "@/lib/billing/slip-upload-outbox";
import { getSettings } from "@/lib/settings/get-settings";
import {
  SUPPORTED_ACTIVE_SLIP_PROVIDERS,
  type ActiveExternalSlipProvider,
} from "@/lib/slip-verification/types";
import { SLIP_MAX_SIZE_BYTES, SLIP_MAX_SIZE_MB } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";
import { getSlipReviewUploadCount, MAX_SLIP_UPLOADS_PER_REVIEW } from "@/lib/validation/slip-review-limit";

/** Member upload boundary for §16.4–16.6. */
export function createMemberSlipPost(
  authorize: typeof requireActiveMember = requireActiveMember,
) {
  return async function post(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let user;
    try {
      user = await authorize();
    } catch (err) {
      if (err instanceof AuthorizationError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
    const { groupId } = user;
    if (!groupId) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });

    const { paymentId } = await params;
    if (!mongoose.isValidObjectId(paymentId)) {
      return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    }

    await dbConnect();
    const paymentScope = { _id: paymentId, groupId, userId: user.id };
    const payment = await PaymentModel.findOne(paymentScope).select("+pendingSlipUploadEffects").lean();
    if (!payment) {
      return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    }

    const collection = await CollectionModel.findOne(
      { _id: payment.collectionId, groupId: payment.groupId },
      { title: 1, status: 1 }
    ).lean();
    if (!collection) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    if (collection.status === "cancelled") {
      return NextResponse.json({ error: messages.error }, { status: 409 });
    }
    if (collection.status !== "active" && collection.status !== "completed") {
      return NextResponse.json({ error: messages.error4 }, { status: 409 });
    }
    if (payment.balanceInitializationPending) {
      return NextResponse.json({ error: messages.loadingError }, { status: 409 });
    }

    if (payment.status === "paid" || payment.status === "paid_by_credit") {
      return NextResponse.json({ error: messages.error2 }, { status: 400 });
    }

    if (payment.pendingSlipUploadEffects && !await flushSlipUploadEffects(payment, payment.pendingSlipUploadEffects)) {
      return NextResponse.json({ error: messages.loadingError }, { status: 409 });
    }
    const uploadCount = getSlipReviewUploadCount(payment);
    if (uploadCount >= MAX_SLIP_UPLOADS_PER_REVIEW) {
      return NextResponse.json({ error: messages.reviewUploadLimit }, { status: 409 });
    }

    const bodyRead = await readFormBody(request, SLIP_MAX_SIZE_BYTES + UPLOAD_FORM_OVERHEAD_BYTES);
    if (!bodyRead.ok) return bodyRead.response;
    const formData = bodyRead.value;
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: messages.pleaseError }, { status: 400 });
    }
    if (file.size > SLIP_MAX_SIZE_BYTES) {
      return NextResponse.json(
        { error: formatMessage(messages.error3, { SLIP_MAX_SIZE_MB: `${SLIP_MAX_SIZE_MB}` }) },
        { status: 413 }
      );
    }

    const paidAmountBahtRaw = formData.get("paidAmountBaht");
    const paidAmountBaht = typeof paidAmountBahtRaw === "string" ? Number.parseFloat(paidAmountBahtRaw) : NaN;
    if (!isValidPositiveAmountBaht(paidAmountBaht)) {
      return NextResponse.json({ error: messages.pleaseError2 }, { status: 400 });
    }

    const noteRaw = formData.get("note");
    const memberNote = typeof noteRaw === "string" && noteRaw.trim() !== "" ? noteRaw.trim().slice(0, 1000) : null;

    const ocrRawText = readOptionalString(formData.get("ocrRawText"), 5000);
    const ocrReferenceId = readOptionalString(formData.get("ocrReferenceId"), 200);
    const ocrReceiverText = readOptionalString(formData.get("ocrReceiverText"), 500);
    const ocrAmountBahtRaw = formData.get("ocrAmountBaht");
    const ocrAmountBaht = typeof ocrAmountBahtRaw === "string" ? Number.parseFloat(ocrAmountBahtRaw) : NaN;
    const ocrExtractedAmountSatang = isValidPositiveAmountBaht(ocrAmountBaht) ? bahtToSatang(ocrAmountBaht) : null;
    const ocrDateTimeRaw = formData.get("ocrDateTime");
    const ocrExtractedDateTime =
      typeof ocrDateTimeRaw === "string" && ocrDateTimeRaw !== "" && !Number.isNaN(Date.parse(ocrDateTimeRaw))
        ? new Date(ocrDateTimeRaw)
        : null;

    const buffer = Buffer.from(await file.arrayBuffer());
    const validation = await validateSlipFile(buffer);
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const [decodedQr, duplicateWarning, settings] = await Promise.all([
      decodeSlipQr(buffer),
      detectDuplicateSlip(groupId, validation.fileHash, ocrReferenceId),
      getSettings().catch(() => null),
    ]);
    const qrTransaction = decodedQr ? decodedQr.transaction : decodedQr;
    const rawProvider = settings?.slipVerification?.provider;
    const enabledProvider =
      typeof rawProvider === "string" &&
      (SUPPORTED_ACTIVE_SLIP_PROVIDERS as readonly string[]).includes(rawProvider)
        ? (rawProvider as ActiveExternalSlipProvider)
        : null;

    const isReplacement = payment.status === "pending_review";
    const previousActiveSlipSubmissionId = payment.activeSlipSubmissionId;
    const slipSubmissionId = new mongoose.Types.ObjectId();
    const initialSlipSubmissionId = isReplacement
      ? payment.pendingSlipReview?.initialSlipSubmissionId ?? previousActiveSlipSubmissionId ?? slipSubmissionId
      : slipSubmissionId;
    const submittedPaidAmountSatang = bahtToSatang(paidAmountBaht);
    // A replacement advances the count without overwriting a concurrent
    // queue completion for the same review round.
    const reviewUpdate = isReplacement && payment.pendingSlipReview
      ? { "pendingSlipReview.uploadCount": uploadCount + 1 }
      : {
        pendingSlipReview: {
          initialSlipSubmissionId,
          uploadCount: uploadCount + 1,
          ...(isReplacement ? {} : { adminNoticeQueued: false }),
        },
      };
    const paymentFilter = {
      ...paymentScope,
      collectionId: payment.collectionId,
      status: payment.status,
      balanceInitializationPending: { $ne: true },
      activeSlipSubmissionId: previousActiveSlipSubmissionId,
      pendingSlipUploadEffects: { $exists: false },
      ...paymentRevisionFilter(payment.mutationRevision ?? 0),
    };
    const conflict = () => NextResponse.json(
      { error: isReplacement ? messages.error5 : messages.error6 },
      { status: 409 },
    );

    // Keep caller-controlled reads and image decoding outside the collection lease.
    const collectionScope = { collectionId: payment.collectionId, groupId };
    const lock = await acquireCollectionMutationLock({ ...collectionScope, mode: "payment" });
    if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });

    const shouldEnqueueExternalVerification = Boolean(enabledProvider && decodedQr?.rawPayload);
    const occurredAt = new Date();
    const pendingEffects = {
      slipId: slipSubmissionId,
      previousSlipId: previousActiveSlipSubmissionId ?? null,
      reviewWindowId: initialSlipSubmissionId,
      isReplacement,
      actorEmail: user.email ?? "",
      memberName: user.name ?? "",
      amountSatang: submittedPaidAmountSatang,
      duplicateWarning,
      enqueueExternalVerification: shouldEnqueueExternalVerification,
      occurredAt,
      nextAttemptAt: occurredAt,
    };

    try {
      // The lease protects the collection state. Recheck ownership and payment
      // revision after acquiring it, before storing evidence for this snapshot.
      const [member, currentPayment] = await Promise.all([
        UserModel.exists({ _id: user.id, groupId, status: "active" }),
        PaymentModel.exists(paymentFilter),
      ]);
      if (!member) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
      if (!currentPayment) return conflict();

      const gridfsFileId = await uploadSlipFile(buffer, file.name || "slip", validation.mimeType);
      const discardUnattached = async () => {
        await Promise.allSettled([
          SlipSubmissionModel.deleteOne({ _id: slipSubmissionId, paymentId, groupId }),
          deleteSlipFile(gridfsFileId),
        ]);
      };
      // Publish the background verification job only after the payment attach commits
      // via flushSlipUploadEffects so the scheduler never cleans up an unattached slip.
      const initialExternalVerification = enabledProvider
        ? decodedQr?.rawPayload
          ? {
              externalVerification: {
                provider: enabledProvider,
                status: "pending" as const,
                checkedAt: occurredAt,
                verifiedAmountSatang: null,
                receiverName: null,
                receiverAccount: null,
                senderName: null,
                sendingBank: null,
                receivingBank: null,
                transRef: null,
                transDateTime: null,
                amountMatch: "unavailable" as const,
                receiverMatch: "unavailable" as const,
                errorCode: null,
                errorMessage: null,
              },
            }
          : {
              externalVerification: {
                provider: enabledProvider,
                status: "qr_unreadable" as const,
                checkedAt: occurredAt,
                verifiedAmountSatang: null,
                receiverName: null,
                receiverAccount: null,
                senderName: null,
                sendingBank: null,
                receivingBank: null,
                transRef: null,
                transDateTime: null,
                amountMatch: "unavailable" as const,
                receiverMatch: "unavailable" as const,
                errorCode: "qr_unreadable",
                errorMessage: "Could not decode QR payload from slip image",
              },
            }
        : {};
      try {
        await SlipSubmissionModel.create({
          _id: slipSubmissionId,
          groupId: payment.groupId,
          paymentId: payment._id,
          userId: user.id,
          gridfsFileId,
          fileHash: validation.fileHash,
          mimeType: validation.mimeType,
          fileSize: buffer.byteLength,
          submittedPaidAmountSatang,
          memberNote,
          ocrRawText,
          ocrExtractedAmountSatang,
          ocrExtractedDateTime,
          ocrExtractedReferenceId: ocrReferenceId,
          ocrExtractedReceiverText: ocrReceiverText,
          qrTransaction,
          ...initialExternalVerification,
        });
      } catch (error) {
        await discardUnattached();
        throw error;
      }

      if (!await renewCollectionMutationLock({ ...collectionScope, token: lock.token })) {
        await discardUnattached();
        return NextResponse.json({ error: messages.error4 }, { status: 409 });
      }

      // The quota advances with the active-slip compare-and-set. A concurrent
      // writer using the same snapshot loses without consuming another slot.
      // A thrown write can have committed. Keep its evidence until the state is known.
      const updated = await PaymentModel.updateOne(paymentFilter, {
        $inc: { mutationRevision: 1 },
        $set: {
          activeSlipSubmissionId: slipSubmissionId,
          pendingSlipUploadEffects: pendingEffects,
          status: "pending_review",
          ...reviewUpdate,
          duplicateWarning,
          rejectionReason: null,
          reviewedBy: null,
          reviewedAt: null,
          adminReviewNote: null,
        },
      });
      if (!updated.modifiedCount) {
        await discardUnattached();
        return conflict();
      }
    } finally {
      await releaseCollectionMutationLock({ ...collectionScope, token: lock.token }).catch(() => {
        console.warn("Slip upload payment lease could not be released; it will expire");
      });
    }

    // The active slip and its effects committed together. Retry side effects in the
    // scheduler if they could not be delivered here; never ask members to resubmit.
    // External slip verification is queued on the slip document and processed in the
    // background scheduler (or on manual admin reverify), never delaying upload response.
    await flushSlipUploadEffects(payment, pendingEffects);
    return NextResponse.json({ ok: true, slipSubmissionId: String(slipSubmissionId) });
  };
}

function readOptionalString(value: FormDataEntryValue | null, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, maxLength);
}
