import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { AuthorizationError } from "@/lib/auth/session";
import { requireCohortAdminForRoute } from "@/lib/auth/cohort-route";
import { dbConnect } from "@/lib/db/connect";
import {
  CollectionModel,
  MemberBalanceLedgerModel,
  NotificationJobModel,
  PaymentModel,
  SlipSubmissionModel,
  StudentRecordModel,
  UserModel,
} from "@/lib/db/models";
import {
  buildCsvContentDisposition,
  buildPaymentsCsv,
  DEFAULT_EXPORT_FIELD_KEYS,
  EXPORT_FIELD_DEFINITIONS,
  type PaymentExportRow,
} from "@/lib/csv/export-payments";
import { writeAuditLog } from "@/lib/audit/log";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import type { NotificationJobStatus, PaymentStatus } from "@/lib/constants";
import { getCohortById } from "@/lib/cohorts";
import { rejectCrossSiteRequest } from "@/lib/http/same-origin";
import { enforceRateLimit } from "@/lib/http/rate-limit";

const NOTIFICATION_STATUS_LABELS: Record<NotificationJobStatus, string> = {
  queued: "รอคิว",
  processing: "กำลังส่ง",
  sent: "ส่งแล้ว",
  failed: "ล้มเหลว",
  cancelled: "ยกเลิก",
};

const KNOWN_FIELD_KEYS = new Set(EXPORT_FIELD_DEFINITIONS.map((f) => f.key));

/** Requirement §25: CSV export of a collection's payments, restricted to admin-selected fields. */
export async function GET(request: Request, { params }: { params: Promise<{ cohort: string; collectionId: string }> }) {
  const crossSite = rejectCrossSiteRequest(request);
  if (crossSite) return crossSite;

  let admin;
  let groupId: string;
  try {
    const context = await requireCohortAdminForRoute(params);
    admin = context.user;
    groupId = context.groupId;
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    throw err;
  }

  const rateLimited = await enforceRateLimit("adminExportImport", admin.id);
  if (rateLimited) return rateLimited;

  const { collectionId } = await params;
  if (!mongoose.isValidObjectId(collectionId)) {
    return NextResponse.json({ error: "ไม่พบรายการเก็บเงิน" }, { status: 404 });
  }

  const url = new URL(request.url);
  const requestedFields = url.searchParams.get("fields");
  const fieldKeys = requestedFields
    ? requestedFields.split(",").filter((k) => KNOWN_FIELD_KEYS.has(k))
    : DEFAULT_EXPORT_FIELD_KEYS;

  await dbConnect();
  const collection = await CollectionModel.findOne({ _id: collectionId, groupId }).lean();
  if (!collection) {
    return NextResponse.json({ error: "ไม่พบรายการเก็บเงิน" }, { status: 404 });
  }

  const payments = await PaymentModel.find({ collectionId, groupId }).lean();
  const cohort = await getCohortById(groupId);
  const paymentIds = payments.map((p) => p._id);
  const studentRecordIds = payments.map((p) => p.studentRecordId);
  const userIds = [
    ...payments.map((p) => p.userId),
    ...payments.map((p) => p.reviewedBy).filter((id): id is NonNullable<typeof id> => !!id),
  ];
  const activeSlipIds = payments
    .map((p) => p.activeSlipSubmissionId)
    .filter((id): id is NonNullable<typeof id> => !!id);

  const [studentRecords, users, slips, ledgerEntries, notificationJobs] = await Promise.all([
    StudentRecordModel.find({ _id: { $in: studentRecordIds }, groupId }, { fullName: 1 }).lean(),
    UserModel.find(
      { _id: { $in: userIds }, $or: [{ groupId }, { isSuperAdmin: true }] },
      { name: 1, email: 1 }
    ).lean(),
    SlipSubmissionModel.find({ _id: { $in: activeSlipIds }, groupId }).lean(),
    MemberBalanceLedgerModel.find({ paymentId: { $in: paymentIds }, groupId }).sort({ createdAt: 1 }).lean(),
    NotificationJobModel.find({ paymentId: { $in: paymentIds }, groupId, type: "collection_notice" }, { paymentId: 1, status: 1 }).lean(),
  ]);

  const studentRecordById = new Map(studentRecords.map((s) => [String(s._id), s]));
  const userById = new Map(users.map((u) => [String(u._id), u]));
  const slipById = new Map(slips.map((s) => [String(s._id), s]));
  const notificationByPaymentId = new Map(notificationJobs.map((n) => [String(n.paymentId), n]));
  const lastLedgerBalanceByPaymentId = new Map<string, number>();
  for (const entry of ledgerEntries) {
    if (entry.paymentId) lastLedgerBalanceByPaymentId.set(String(entry.paymentId), entry.balanceAfterSatang);
  }

  const rows: PaymentExportRow[] = payments.map((payment) => {
    const studentRecord = studentRecordById.get(String(payment.studentRecordId));
    const user = userById.get(String(payment.userId));
    const reviewer = payment.reviewedBy ? userById.get(String(payment.reviewedBy)) : null;
    const slip = payment.activeSlipSubmissionId ? slipById.get(String(payment.activeSlipSubmissionId)) : null;
    const notification = notificationByPaymentId.get(String(payment._id));

    return {
      cohortCode: cohort?.cohortCode ?? "",
      studentId: studentRecord?.studentId ?? "",
      googleProfileName: user?.name ?? "",
      studentRecordFullName: studentRecord?.fullName ?? "",
      email: user?.email ?? "",
      collectionTitle: collection.title,
      collectionStatus: collection.status as PaymentExportRow["collectionStatus"],
      originalAmountSatang: payment.originalAmountSatang,
      balanceAppliedSatang: payment.balanceAppliedSatang,
      netAmountDueSatang: payment.netAmountDueSatang,
      paidAmountSatang: payment.paidAmountSatang,
      resultingBalanceSatang: lastLedgerBalanceByPaymentId.get(String(payment._id)) ?? null,
      status: collection.status === "cancelled"
        ? payment.status as PaymentStatus
        : getDisplayPaymentStatus(payment.status as PaymentStatus, collection.dueDate),
      dueDate: collection.dueDate,
      submittedAt: slip?.createdAt ?? null,
      reviewedAt: payment.reviewedAt ?? null,
      reviewerName: reviewer?.name ?? null,
      rejectionReason: payment.rejectionReason ?? null,
      ocrAmountSatang: slip?.ocrExtractedAmountSatang ?? null,
      ocrDateTime: slip?.ocrExtractedDateTime ?? null,
      ocrReferenceId: slip?.ocrExtractedReferenceId ?? null,
      duplicateWarning: Boolean(payment.duplicateWarning?.imageHash || payment.duplicateWarning?.referenceId),
      memberNote: slip?.memberNote ?? null,
      adminReviewNote: payment.adminReviewNote ?? null,
      notificationStatus: notification ? NOTIFICATION_STATUS_LABELS[notification.status as NotificationJobStatus] : null,
    };
  });

  const csv = buildPaymentsCsv(rows, fieldKeys);

  await writeAuditLog({
    actorUserId: admin.id,
    actorEmail: admin.email ?? "",
    groupId,
    category: "import_export",
    action: "payments_exported",
    entityType: "Collection",
    entityId: collection._id,
    metadata: { fields: fieldKeys, rowCount: rows.length },
  });

  const UTF8_BOM = "﻿"; // Excel needs the BOM to open Thai text as UTF-8 rather than the system locale.
  return new NextResponse(UTF8_BOM + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": buildCsvContentDisposition(collection.title),
    },
  });
}
