import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { uploadSlipFile } from "@/lib/storage/gridfs";
import { validateSlipFile } from "@/lib/validation/slip-upload";
import { detectDuplicateSlip } from "@/lib/validation/duplicate-slip";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";
import { writeAuditLog } from "@/lib/audit/log";
import { enqueueAdminSlipSubmittedNotice } from "@/lib/notifications/enqueue";
import { SLIP_MAX_SIZE_BYTES, SLIP_MAX_SIZE_MB } from "@/lib/constants";

/** Requirement §16.4/§16.5/§16.6: member submits a slip (image + paid amount + optional note + client-side OCR fields). */
export async function POST(request: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  let user;
  try {
    user = await requireActiveMember();
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findById(paymentId);
  if (!payment || String(payment.userId) !== user.id) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  }

  if (payment.status === "pending_review") {
    return NextResponse.json({ error: "มีสลิปที่รอตรวจสอบอยู่แล้ว กรุณารอผลการตรวจสอบ" }, { status: 400 });
  }
  if (payment.status === "paid" || payment.status === "paid_by_credit") {
    return NextResponse.json({ error: "รายการนี้ชำระเงินแล้ว" }, { status: 400 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "กรุณาแนบไฟล์สลิป" }, { status: 400 });
  }
  if (file.size > SLIP_MAX_SIZE_BYTES) {
    return NextResponse.json(
      { error: `ไฟล์มีขนาดใหญ่เกิน ${SLIP_MAX_SIZE_MB} MB` },
      { status: 413 }
    );
  }

  const paidAmountBahtRaw = formData.get("paidAmountBaht");
  const paidAmountBaht = typeof paidAmountBahtRaw === "string" ? Number.parseFloat(paidAmountBahtRaw) : NaN;
  if (!isValidPositiveAmountBaht(paidAmountBaht)) {
    return NextResponse.json({ error: "กรุณากรอกยอดที่จ่ายให้ถูกต้อง" }, { status: 400 });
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

  const gridfsFileId = await uploadSlipFile(buffer, file.name || "slip", validation.mimeType);

  const duplicateWarning = await detectDuplicateSlip(validation.fileHash, ocrReferenceId);

  const slipSubmission = await SlipSubmissionModel.create({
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
  });

  payment.activeSlipSubmissionId = slipSubmission._id;
  payment.status = "pending_review";
  payment.duplicateWarning = duplicateWarning;
  await payment.save();

  await writeAuditLog({
    actorUserId: user.id,
    actorEmail: user.email ?? "",
    category: "payment",
    action: "slip_submitted",
    entityType: "Payment",
    entityId: payment._id,
    metadata: {
      slipSubmissionId: String(slipSubmission._id),
      submittedPaidAmountSatang: slipSubmission.submittedPaidAmountSatang,
      duplicateWarning,
    },
  });

  const collection = await CollectionModel.findById(payment.collectionId, { title: 1 }).lean();
  const appUrl = process.env.APP_URL ?? "";
  await enqueueAdminSlipSubmittedNotice({
    paymentId: payment._id,
    collectionId: payment.collectionId,
    templateData: {
      memberName: user.name ?? "",
      collectionTitle: collection?.title ?? "",
      submittedPaidAmountSatang: slipSubmission.submittedPaidAmountSatang,
      reviewUrl: `${appUrl}/admin/payments/${payment._id}`,
    },
  });

  return NextResponse.json({ ok: true, slipSubmissionId: String(slipSubmission._id), duplicateWarning });
}

function readOptionalString(value: FormDataEntryValue | null, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, maxLength);
}
