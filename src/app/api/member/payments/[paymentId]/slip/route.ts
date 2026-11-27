import { apiMemberPaymentsPaymentIdSlipRouteMessages as messages } from "@/i18n/messages/th/payments/api-member";
import { formatMessage } from "@/i18n/format-message";

import { readFormBody, UPLOAD_FORM_OVERHEAD_BYTES } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { paymentRevisionFilter } from "@/lib/db/payment-revision";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";
import { validateSlipFile } from "@/lib/validation/slip-upload";
import { detectDuplicateSlip } from "@/lib/validation/duplicate-slip";
import { decodeSlipTransaction } from "@/lib/billing/decode-slip-transaction";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";
import { writeAuditLog } from "@/lib/audit/log";
import { enqueueAdminSlipSubmittedNotice } from "@/lib/notifications/enqueue";
import { getCohortById } from "@/lib/cohorts";
import { SLIP_MAX_SIZE_BYTES, SLIP_MAX_SIZE_MB } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";

/** Requirement §16.4/§16.5/§16.6: member submits a slip (image + paid amount + optional note + client-side OCR fields). */
export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let user;
  try {
    user = await requireActiveMember();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }
  if (!user.groupId) return NextResponse.json({ error: messages.notFoundError }, { status: 404 });

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId: user.groupId, userId: user.id });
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
  const lock = await acquireCollectionMutationLock({ collectionId: payment.collectionId, groupId: payment.groupId, mode: "payment" });
  if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });

  try {

  if (payment.balanceInitializationPending) {
    return NextResponse.json({ error: messages.loadingError }, { status: 409 });
  }

  if (payment.status === "paid" || payment.status === "paid_by_credit") {
    return NextResponse.json({ error: messages.error2 }, { status: 400 });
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

  const [qrTransaction, duplicateWarning] = await Promise.all([
    decodeSlipTransaction(buffer),
    detectDuplicateSlip(String(user.groupId), validation.fileHash, ocrReferenceId),
  ]);
  const gridfsFileId = await uploadSlipFile(buffer, file.name || "slip", validation.mimeType);

  const previousActiveSlipSubmissionId = payment.activeSlipSubmissionId;
  const slipSubmission = await SlipSubmissionModel.create({
    groupId: payment.groupId,
    paymentId: payment._id,
    userId: user.id,
    gridfsFileId,
    fileHash: validation.fileHash,
    mimeType: validation.mimeType,
    fileSize: buffer.byteLength,
    submittedPaidAmountSatang: bahtToSatang(paidAmountBaht),
    memberNote,
    ocrRawText,
    ocrExtractedAmountSatang,
    ocrExtractedDateTime,
    ocrExtractedReferenceId: ocrReferenceId,
    ocrExtractedReceiverText: ocrReceiverText,
    qrTransaction,
  });

  if (!await renewCollectionMutationLock({ collectionId: payment.collectionId, groupId: payment.groupId, token: lock.token })) {
    await SlipSubmissionModel.deleteOne({ _id: slipSubmission._id });
    try {
      await deleteSlipFile(gridfsFileId);
    } catch {
      // A cleanup failure leaves only an unreachable file; no payment was changed.
    }
    return NextResponse.json({ error: messages.error4 }, { status: 409 });
  }

  const updatedPayment = await PaymentModel.findOneAndUpdate(
    {
      _id: payment._id,
      groupId: payment.groupId,
      userId: user.id,
      status: payment.status,
      balanceInitializationPending: { $ne: true },
      activeSlipSubmissionId: previousActiveSlipSubmissionId,
      ...paymentRevisionFilter(payment.mutationRevision ?? 0),
    },
    {
      $inc: { mutationRevision: 1 },
      $set: {
        activeSlipSubmissionId: slipSubmission._id,
        status: "pending_review",
        duplicateWarning,
        rejectionReason: null,
        reviewedBy: null,
        reviewedAt: null,
        adminReviewNote: null,
      },
    },
    { returnDocument: "after" }
  );

  if (!updatedPayment) {
    await SlipSubmissionModel.deleteOne({ _id: slipSubmission._id });
    try {
      await deleteSlipFile(gridfsFileId);
    } catch {
      // The database state is safe; a rare cleanup failure only leaves an unreachable GridFS file.
    }
    return NextResponse.json(
      {
        error:
          payment.status === "pending_review"
            ? messages.error5
            : messages.error6,
      },
      { status: 409 }
    );
  }

  if (previousActiveSlipSubmissionId) {
    await SlipSubmissionModel.findOneAndUpdate(
      { _id: previousActiveSlipSubmissionId, paymentId: payment._id, groupId: payment.groupId },
      { $set: { supersededAt: new Date(), supersededBy: slipSubmission._id } },
      { returnDocument: "after" }
    );
  }

  await writeAuditLog({
    actorUserId: user.id,
    actorEmail: user.email ?? "",
    groupId: payment.groupId,
    category: "payment",
    action: payment.status === "pending_review" ? "slip_replaced" : "slip_submitted",
    entityType: "Payment",
    entityId: payment._id,
    metadata: {
      slipSubmissionId: String(slipSubmission._id),
      submittedPaidAmountSatang: slipSubmission.submittedPaidAmountSatang,
      duplicateWarning,
      replacedSlipSubmissionId: previousActiveSlipSubmissionId ? String(previousActiveSlipSubmissionId) : null,
    },
  });

  const cohort = await getCohortById(payment.groupId);
  const appUrl = process.env.APP_URL ?? "";
  await enqueueAdminSlipSubmittedNotice({
    groupId: payment.groupId,
    paymentId: updatedPayment._id,
    collectionId: updatedPayment.collectionId,
    templateData: {
      memberName: user.name ?? "",
      collectionTitle: collection?.title ?? "",
      submittedPaidAmountSatang: slipSubmission.submittedPaidAmountSatang,
      reviewUrl: `${appUrl}${cohort ? `/admin/${cohort.cohortCode}/payments/${updatedPayment._id}` : "/admin"}`,
    },
  });

  return NextResponse.json({ ok: true, slipSubmissionId: String(slipSubmission._id), duplicateWarning });
  } finally {
    await releaseCollectionMutationLock({ collectionId: payment.collectionId, groupId: payment.groupId, token: lock.token });
  }
}

function readOptionalString(value: FormDataEntryValue | null, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, maxLength);
}
