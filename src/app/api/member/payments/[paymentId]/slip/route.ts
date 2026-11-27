import { readFormBody, UPLOAD_FORM_OVERHEAD_BYTES } from "@/lib/http/request-body";
import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError, requireActiveMember } from "@/lib/auth/session";
import { paymentRevisionFilter } from "@/lib/db/payment-revision";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { deleteSlipFile, uploadSlipFile } from "@/lib/storage/gridfs";
import { validateSlipFile } from "@/lib/validation/slip-upload";
import { decodeSlipQr } from "@/lib/validation/decode-slip-qr";
import { parseBotMiniQr } from "@/lib/validation/bot-mini-qr";
import { detectDuplicateSlip, findActiveDuplicateQrSlip } from "@/lib/validation/duplicate-slip";
import { verifySlipWithConfiguredProvider } from "@/lib/slip-verification/registry";
import { approvePayment } from "@/lib/billing/approve-payment";
import { isValidPositiveAmountBaht, bahtToSatang } from "@/lib/validation/amount";
import { writeAuditLog } from "@/lib/audit/log";
import { enqueueAdminSlipSubmittedNotice } from "@/lib/notifications/enqueue";
import { getCohortById, getCohortSettings } from "@/lib/cohorts";
import { SLIP_MAX_SIZE_BYTES, SLIP_MAX_SIZE_MB } from "@/lib/constants";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { acquireCollectionMutationLock, releaseCollectionMutationLock, renewCollectionMutationLock } from "@/lib/billing/collection-mutation-lock";

const AUTO_VERIFY_SYSTEM_ACTOR_ID = "000000000000000000000000";

function isMongoDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === 11000
  );
}

/** Requirement §16.4/§16.5/§16.6: member submits a slip with 2-stage verification (BOT Mini-QR -> optional Slip API). */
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

  const rateLimited = await enforceRateLimit("slipUpload", user.id);
  if (rateLimited) return rateLimited;

  if (!user.groupId) return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });

  const { paymentId } = await params;
  if (!mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  }

  await dbConnect();
  const payment = await PaymentModel.findOne({ _id: paymentId, groupId: user.groupId, userId: user.id });
  if (!payment) {
    return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  }

  const collection = await CollectionModel.findOne(
    { _id: payment.collectionId, groupId: payment.groupId },
    { title: 1, status: 1 }
  ).lean();
  if (!collection) return NextResponse.json({ error: "ไม่พบรายการที่ต้องชำระ" }, { status: 404 });
  if (collection.status === "cancelled") {
    return NextResponse.json({ error: "รายการนี้ถูกยกเลิกแล้ว ไม่สามารถส่งหรือแทนที่สลิปได้" }, { status: 409 });
  }
  const lock = await acquireCollectionMutationLock({ collectionId: payment.collectionId, groupId: payment.groupId, mode: "payment" });
  if (!lock.ok) return NextResponse.json({ error: lock.error }, { status: lock.status });

  try {
    if (payment.balanceInitializationPending) {
      return NextResponse.json({ error: "กำลังตั้งยอดเรียกเก็บเงิน กรุณารีเฟรชแล้วลองใหม่" }, { status: 409 });
    }

    if (payment.status === "paid" || payment.status === "paid_by_credit") {
      return NextResponse.json({ error: "รายการนี้ชำระเงินแล้ว" }, { status: 400 });
    }

    const bodyRead = await readFormBody(request, SLIP_MAX_SIZE_BYTES + UPLOAD_FORM_OVERHEAD_BYTES);
    if (!bodyRead.ok) return bodyRead.response;
    const formData = bodyRead.value;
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

    // --- Stage 1: Local BOT Mini-QR decode & cross-cohort transRef dedup (runs before GridFS & paid APIs) ---
    const decodedQr = await decodeSlipQr(buffer);
    if (!decodedQr.found) {
      return NextResponse.json(
        { error: "ไม่พบ QR Code บนสลิป กรุณาอัปโหลดภาพสลิปโอนเงินจากแอปธนาคารที่เห็น QR Code ชัดเจน" },
        { status: 400 }
      );
    }

    const botQr = parseBotMiniQr(decodedQr.rawPayload);
    if (!botQr.ok) {
      return NextResponse.json(
        { error: "QR Code บนรูปนี้ไม่ใช่สลิปโอนเงินมาตรฐานธนาคาร (BOT Mini-QR)" },
        { status: 400 }
      );
    }

    const previousActiveSlipSubmissionId = payment.activeSlipSubmissionId;
    const activeQrDup = await findActiveDuplicateQrSlip(
      botQr.sendingBank,
      botQr.transRef,
      previousActiveSlipSubmissionId ? String(previousActiveSlipSubmissionId) : undefined
    );
    if (activeQrDup) {
      return NextResponse.json(
        { error: "สลิปนี้ถูกใช้งานในระบบไปแล้ว (เลขธุรกรรมใน QR ซ้ำกับรายการอื่น)" },
        { status: 409 }
      );
    }

    // --- Stage 2: Optional external Slip Verification API (only runs after Stage 1 passes) ---
    const cohortSettings = await getCohortSettings(payment.groupId);
    const submittedPaidAmountSatang = bahtToSatang(paidAmountBaht);
    const { result: apiResult, config: apiConfig } = await verifySlipWithConfiguredProvider({
      qrRawPayload: botQr.rawPayload,
      qrSendingBank: botQr.sendingBank,
      qrTransRef: botQr.transRef,
      expectedAmountSatang: payment.netAmountDueSatang,
      expectedPromptPayId: cohortSettings.promptPayId,
      expectedRecipientName: cohortSettings.promptPayRecipientName,
      imageBuffer: buffer,
      mimeType: validation.mimeType,
    });

    if (apiConfig.enabled && apiConfig.provider !== "none") {
      if (apiConfig.policy === "assist_fail_open" && apiResult.status === "not_found") {
        return NextResponse.json(
          { error: "ไม่พบข้อมูลสลิปนี้ในระบบธนาคาร กรุณาตรวจสอบสลิปอีกครั้ง" },
          { status: 400 }
        );
      }
      if (apiConfig.policy === "strict_fail_closed") {
        if (apiResult.status === "not_found") {
          return NextResponse.json(
            { error: "ไม่พบข้อมูลสลิปนี้ในระบบธนาคาร กรุณาตรวจสอบสลิปอีกครั้ง" },
            { status: 400 }
          );
        }
        if (apiResult.status === "mismatch") {
          return NextResponse.json(
            { error: "ยอดเงินหรือบัญชีผู้รับในสลิปไม่ตรงกับรายการที่เรียกเก็บ กรุณาตรวจสอบอีกครั้ง" },
            { status: 400 }
          );
        }
        if (apiResult.status !== "verified") {
          return NextResponse.json(
            { error: "ไม่สามารถเชื่อมต่อระบบตรวจสลิปธนาคารได้ชั่วคราว กรุณาลองใหม่อีกครั้ง" },
            { status: 503 }
          );
        }
      }
    }

    const duplicateWarning = await detectDuplicateSlip(
      String(user.groupId),
      validation.fileHash,
      ocrReferenceId ?? botQr.transRef,
      previousActiveSlipSubmissionId ? String(previousActiveSlipSubmissionId) : undefined
    );

    const gridfsFileId = await uploadSlipFile(buffer, file.name || "slip", validation.mimeType);

    // If replacing a pending_review slip that carries the exact same BOT Mini-QR transRef
    // (e.g. member re-uploaded the same slip to fix a typo in Baht amount), temporarily release
    // the previous slip's dedup lock so the partial unique index accepts the new row, and
    // restore it if the payment CAS update below loses a race.
    let releasedPreviousDedup = false;
    if (previousActiveSlipSubmissionId) {
      const releaseRes = await SlipSubmissionModel.updateOne(
        {
          _id: previousActiveSlipSubmissionId,
          paymentId: payment._id,
          groupId: payment.groupId,
          qrSendingBank: botQr.sendingBank,
          qrTransRef: botQr.transRef,
          isActiveForDedup: true,
        },
        { $set: { isActiveForDedup: false } }
      );
      releasedPreviousDedup = releaseRes.modifiedCount === 1;
    }

    const restorePreviousDedup = async () => {
      if (releasedPreviousDedup && previousActiveSlipSubmissionId) {
        await SlipSubmissionModel.updateOne(
          { _id: previousActiveSlipSubmissionId, paymentId: payment._id, groupId: payment.groupId },
          { $set: { isActiveForDedup: true } }
        );
      }
    };

    let slipSubmission;
    try {
      slipSubmission = await SlipSubmissionModel.create({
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
        qrSendingBank: botQr.sendingBank,
        qrTransRef: botQr.transRef,
        qrRawPayload: botQr.rawPayload,
        isActiveForDedup: true,
        apiVerification: apiResult,
      });
    } catch (err) {
      await restorePreviousDedup();
      try {
        await deleteSlipFile(gridfsFileId);
      } catch {
        // Leave no orphaned storage error blocking conflict response.
      }
      if (isMongoDuplicateKeyError(err)) {
        return NextResponse.json(
          { error: "สลิปนี้ถูกใช้งานในระบบไปแล้ว (เลขธุรกรรมใน QR ซ้ำกับรายการอื่น)" },
          { status: 409 }
        );
      }
      throw err;
    }

    if (!await renewCollectionMutationLock({ collectionId: payment.collectionId, groupId: payment.groupId, token: lock.token })) {
      await SlipSubmissionModel.deleteOne({ _id: slipSubmission._id });
      await restorePreviousDedup();
      try {
        await deleteSlipFile(gridfsFileId);
      } catch {
        // A cleanup failure leaves only an unreachable file; no payment was changed.
      }
      return NextResponse.json({ error: "รายการนี้เพิ่งถูกยกเลิกหรืออัปเดต กรุณารีเฟรชหน้า" }, { status: 409 });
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
      await restorePreviousDedup();
      try {
        await deleteSlipFile(gridfsFileId);
      } catch {
        // The database state is safe; a rare cleanup failure only leaves an unreachable GridFS file.
      }
      return NextResponse.json(
        {
          error:
            payment.status === "pending_review"
              ? "รายการนี้เพิ่งถูกตรวจสอบแล้ว กรุณารีเฟรชหน้า"
              : "รายการนี้เพิ่งถูกอัปเดต กรุณารีเฟรชหน้าแล้วลองใหม่",
        },
        { status: 409 }
      );
    }

    if (previousActiveSlipSubmissionId) {
      await SlipSubmissionModel.findOneAndUpdate(
        { _id: previousActiveSlipSubmissionId, paymentId: payment._id, groupId: payment.groupId },
        { $set: { supersededAt: new Date(), supersededBy: slipSubmission._id, isActiveForDedup: false } },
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
        qrSendingBank: botQr.sendingBank,
        qrTransRef: botQr.transRef,
        apiVerificationProvider: apiResult.provider,
        apiVerificationStatus: apiResult.status,
        duplicateWarning,
        replacedSlipSubmissionId: previousActiveSlipSubmissionId ? String(previousActiveSlipSubmissionId) : null,
      },
    });

    const canAutoApprove =
      apiConfig.enabled &&
      apiConfig.autoApproveExactMatch &&
      apiConfig.policy !== "advisory_only" &&
      apiResult.status === "verified" &&
      apiResult.amountMatched === true &&
      apiResult.receiverMatched === "matched" &&
      !duplicateWarning.imageHash &&
      !duplicateWarning.referenceId &&
      submittedPaidAmountSatang === payment.netAmountDueSatang;

    if (canAutoApprove) {
      const autoApproved = await approvePayment({
        paymentId: updatedPayment._id,
        groupId: payment.groupId,
        expectedSlipSubmissionId: slipSubmission._id,
        paidAmountSatang: submittedPaidAmountSatang,
        requireExactAmount: true,
        note: `อนุมัติอัตโนมัติโดยระบบตรวจสลิป (${apiResult.provider})`,
        admin: { id: AUTO_VERIFY_SYSTEM_ACTOR_ID, email: "auto-verify@system" },
      });
      if (autoApproved.ok) {
        return NextResponse.json({
          ok: true,
          autoApproved: true,
          slipSubmissionId: String(slipSubmission._id),
          duplicateWarning,
          apiVerification: {
            provider: apiResult.provider,
            status: apiResult.status,
          },
        });
      }
    }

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

    return NextResponse.json({
      ok: true,
      autoApproved: false,
      slipSubmissionId: String(slipSubmission._id),
      duplicateWarning,
      apiVerification: {
        provider: apiResult.provider,
        status: apiResult.status,
      },
    });
  } finally {
    await releaseCollectionMutationLock({ collectionId: payment.collectionId, groupId: payment.groupId, token: lock.token });
  }
}

function readOptionalString(value: FormDataEntryValue | null, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed.slice(0, maxLength);
}
