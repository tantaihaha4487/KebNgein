import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { apiAdminCohortPaymentsPaymentIdVerifySlipRouteMessages as messages } from "@/i18n/messages/th/payments/api-admin";
import { writeAuditLog } from "@/lib/audit/log";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { AuthorizationError } from "@/lib/auth/session";
import { decodeSlipQr } from "@/lib/billing/decode-slip-transaction";
import { SLIP_MAX_SIZE_BYTES } from "@/lib/constants";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { resolveCollectionPaymentDestination } from "@/lib/payment-destination/resolve";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { getSettings } from "@/lib/settings/get-settings";
import { SUPPORTED_ACTIVE_SLIP_PROVIDERS } from "@/lib/slip-verification/types";
import { verifySlipExternally } from "@/lib/slip-verification/verify-slip";
import { downloadSlipFile } from "@/lib/storage/gridfs";

export type VerifySlipRouteDeps = {
  authorize?: typeof requireCohortAdminForRoute;
  fetchImpl?: typeof fetch;
};

export function createAdminVerifySlipPost(deps: VerifySlipRouteDeps = {}) {
  return async function POST(
    request: Request,
    { params }: { params: Promise<{ cohort: string; paymentId: string }> },
  ) {
    const crossSite = rejectCrossSiteRequest(request);
    if (crossSite) return crossSite;

    let admin;
    let groupId: string;
    let cohortSettings;
    try {
      const context = await (deps.authorize ?? requireCohortAdminForRoute)(params);
      admin = context.user;
      groupId = context.groupId;
      cohortSettings = context.cohort.settings;
    } catch (err) {
      if (err instanceof AuthorizationError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }

    const { paymentId } = await params;
    if (!mongoose.isValidObjectId(paymentId)) {
      return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    }

    await dbConnect();
    const payment = await PaymentModel.findOne({ _id: paymentId, groupId }).lean();
    if (!payment || !payment.activeSlipSubmissionId) {
      return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    }

    const activeSlip = await SlipSubmissionModel.findOne({
      _id: payment.activeSlipSubmissionId,
      paymentId: payment._id,
      groupId,
    }).lean();
    if (!activeSlip) {
      return NextResponse.json({ error: messages.notFoundError }, { status: 404 });
    }

    const settings = await getSettings();
    const provider = settings.slipVerification?.provider ?? "none";
    if (!(SUPPORTED_ACTIVE_SLIP_PROVIDERS as readonly string[]).includes(provider)) {
      return NextResponse.json({ error: messages.providerDisabled }, { status: 400 });
    }

    if (activeSlip.fileSize > SLIP_MAX_SIZE_BYTES) {
      return NextResponse.json({ error: messages.fileUnavailable }, { status: 404 });
    }
    const file = await downloadSlipFile(activeSlip.gridfsFileId);
    if (!file || file.buffer.length > SLIP_MAX_SIZE_BYTES) {
      return NextResponse.json({ error: messages.fileUnavailable }, { status: 404 });
    }

    const [decodedQr, collection] = await Promise.all([
      decodeSlipQr(file.buffer),
      CollectionModel.findOne({ _id: payment.collectionId, groupId }, { paymentDestination: 1 }).lean(),
    ]);
    const externalVerification = await verifySlipExternally({
      settings: settings.slipVerification,
      rawQrPayload: decodedQr?.rawPayload ?? null,
      qrTransaction: decodedQr?.transaction ?? activeSlip.qrTransaction ?? null,
      expectedAmountSatang: payment.netAmountDueSatang,
      cohortSettings: resolveCollectionPaymentDestination(collection ?? {}, cohortSettings),
      deps: deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : undefined,
    });

    if (!externalVerification) {
      return NextResponse.json({ error: messages.providerDisabled }, { status: 400 });
    }

    await SlipSubmissionModel.updateOne(
      { _id: activeSlip._id, groupId },
      {
        $set: {
          externalVerification,
          externalVerificationEnqueuedAt: activeSlip.externalVerificationEnqueuedAt ?? new Date(),
          ...(activeSlip.qrTransaction === undefined && decodedQr !== undefined
            ? { qrTransaction: decodedQr ? decodedQr.transaction : null }
            : {}),
        },
        $unset: { pendingExternalVerification: 1 },
      },
    );

    await writeAuditLog({
      actorUserId: admin.id,
      actorEmail: admin.email ?? "",
      groupId,
      category: "payment",
      action: "slip_external_verified",
      entityType: "Payment",
      entityId: payment._id,
      metadata: {
        slipSubmissionId: String(activeSlip._id),
        provider: externalVerification.provider,
        status: externalVerification.status,
        amountMatch: externalVerification.amountMatch,
        receiverMatch: externalVerification.receiverMatch,
      },
    });

    return NextResponse.json({ ok: true, externalVerification });
  };
}
