import { adminAdminCohortPaymentsPageMessages as messages } from "@/i18n/messages/th/payments/app";
import { formatMessage } from "@/i18n/format-message";

import { requireCohortAdminPage } from "@/lib/auth/page-session";
import mongoose from "mongoose";
import { PaymentFilters } from "@/components/admin/payment-filters";
import { BulkApproveBar, type BulkPaymentRow } from "@/components/admin/bulk-approve-bar";
import { AdminPagination } from "@/components/admin-ui/admin-pagination";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { isOverdue } from "@/lib/billing/overdue";
import { compareSlipOcr, slipTransactionKey } from "@/lib/billing/slip-transaction";
import { findReferencesUsedWithOtherBank, findUsedSlipTransactionKeys, readSlipQrTransaction } from "@/lib/billing/slip-transaction-store";
import type { PaymentStatus } from "@/lib/constants";
import type { ExternalVerificationStatus } from "@/lib/slip-verification/types";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { resolvePaymentStatusFilter } from "@/lib/admin/payment-status-filter";

const STATUS_PRIORITY: Record<PaymentStatus, number> = {
  pending_review: 0,
  unpaid: 1,
  rejected: 1,
  overdue: 1,
  paid: 2,
  paid_by_credit: 2,
};

type SearchParams = {
  collectionId?: string | string[];
  status?: string | string[];
  q?: string | string[];
  duplicate?: string | string[];
  mismatch?: string | string[];
  overdue?: string | string[];
  page?: string | string[];
};

const PAYMENTS_PAGE_SIZE = 20;

function firstParam(value?: string | string[]): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function firstPageValue(value?: string | string[]): number {
  const parsed = Number.parseInt(firstParam(value), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

const LEGACY_QR_DECODES_PER_RENDER = 10;

/** Requirement §17.2/§17.3: pending slip reviews first, with filters for collection/status/member/duplicate/mismatch/overdue. */
export default async function AdminPaymentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ cohort: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { cohort: cohortCode } = await params;
  const { cohort, groupId, user } = await requireCohortAdminPage(cohortCode);
  const queryParams = await searchParams;
  const collectionId = firstParam(queryParams.collectionId);
  const statusFilter = resolvePaymentStatusFilter(firstParam(queryParams.status));
  const queryText = firstParam(queryParams.q);
  const duplicateFilter = firstParam(queryParams.duplicate) === "1";
  const mismatchFilter = firstParam(queryParams.mismatch) === "1";
  const overdueFilter = firstParam(queryParams.overdue) === "1";
  const requestedPage = firstPageValue(queryParams.page);

  await dbConnect();
  const [collections, settings] = await Promise.all([
    CollectionModel.find(
      { groupId, status: { $in: ["active", "completed"] } },
      { title: 1, memberSnapshot: 1, dueDate: 1 }
    ).sort({ createdAt: -1 }).lean(),
    getSettings(),
  ]);
  const collectionById = new Map(collections.map((c) => [String(c._id), c]));

  const mongoFilter: Record<string, unknown> = { groupId, collectionId: { $in: collections.map((collection) => collection._id) } };
  if (collectionId && mongoose.isValidObjectId(collectionId)) {
    mongoFilter.collectionId = collectionId;
  }
  const payments = await PaymentModel.find(mongoFilter).lean();

  const activeSlipIds = payments.map((p) => p.activeSlipSubmissionId).filter((id): id is NonNullable<typeof id> => !!id);
  const activeSlips = await SlipSubmissionModel.find(
    { _id: { $in: activeSlipIds }, groupId },
    { groupId: 1, paymentId: 1, submittedPaidAmountSatang: 1, qrTransaction: 1, ocrExtractedReferenceId: 1, gridfsFileId: 1, fileSize: 1, "externalVerification.status": 1 }
  ).lean();
  const activeSlipById = new Map(activeSlips.map((slip) => [String(slip._id), slip]));
  // Pending slips from before QR reading (normally filled by the backfill) are decoded and
  // cached on first view. Cap the work per render; the rest stay unselectable until read.
  let legacyDecodeBudget = LEGACY_QR_DECODES_PER_RENDER;
  for (const payment of payments) {
    if (payment.status !== "pending_review") continue;
    const slip = activeSlipById.get(String(payment.activeSlipSubmissionId));
    if (!slip || slip.qrTransaction !== undefined || String(slip.paymentId) !== String(payment._id)) continue;
    if (legacyDecodeBudget-- <= 0) break;
    slip.qrTransaction = await readSlipQrTransaction(slip);
  }
  const pendingTransactions = payments.flatMap((payment) => {
    if (payment.status !== "pending_review") return [];
    const slip = activeSlipById.get(String(payment.activeSlipSubmissionId));
    return slip?.qrTransaction ? [slip.qrTransaction] : [];
  });
  const [usedTransactionKeys, otherBankKeys] = await Promise.all([
    findUsedSlipTransactionKeys(pendingTransactions.map(slipTransactionKey)),
    findReferencesUsedWithOtherBank(pendingTransactions),
  ]);

  const query = queryText.trim().toLowerCase();

  let rows: BulkPaymentRow[] = payments.map((payment) => {
    const collection = collectionById.get(String(payment.collectionId));
    const member = collection?.memberSnapshot?.find((m) => String(m.studentRecordId) === String(payment.studentRecordId));
    const currentSlip = activeSlipById.get(String(payment.activeSlipSubmissionId));
    const activeSlip = String(currentSlip?.paymentId) === String(payment._id) ? currentSlip : undefined;
    const status = payment.status as PaymentStatus;
    const dueDate = collection?.dueDate ?? payment.createdAt;
    const displayStatus: PaymentStatus = isOverdue(status, dueDate) ? "overdue" : status;
    const hasMismatch = activeSlip != null && activeSlip.submittedPaidAmountSatang !== payment.netAmountDueSatang;
    let transactionNotice: BulkPaymentRow["transactionNotice"] = null;
    if (status === "pending_review" && activeSlip) {
      if (activeSlip.qrTransaction === undefined) transactionNotice = "unchecked";
      else if (!activeSlip.qrTransaction) transactionNotice = "unreadable";
      else if (usedTransactionKeys.has(slipTransactionKey(activeSlip.qrTransaction))) transactionNotice = "used";
      else if (otherBankKeys.has(slipTransactionKey(activeSlip.qrTransaction))) transactionNotice = "other_bank";
      else if (compareSlipOcr(activeSlip.qrTransaction, activeSlip.ocrExtractedReferenceId) === "mismatch") transactionNotice = "mismatch";
    }
    const hasDuplicate = transactionNotice === "used" || payment.duplicateWarning?.imageHash || payment.duplicateWarning?.referenceId;

    return {
      id: String(payment._id),
      collectionTitle: collection?.title ?? "-",
      memberName: member?.name ?? "-",
      studentId: member?.studentId ?? "-",
      netAmountDueSatang: payment.netAmountDueSatang,
      submittedPaidAmountSatang: activeSlip?.submittedPaidAmountSatang ?? null,
      slipSubmissionId: activeSlip ? String(activeSlip._id) : null,
      status,
      displayStatus,
      dueDate: dueDate.toISOString(),
      hasMismatch,
      hasDuplicate: Boolean(hasDuplicate),
      transactionNotice,
      externalVerificationStatus:
        (activeSlip?.externalVerification?.status as ExternalVerificationStatus | undefined) ?? null,
    };
  });

  if (query) {
    rows = rows.filter(
      (r) => r.memberName.toLowerCase().includes(query) || r.studentId.toLowerCase().includes(query)
    );
  }
  if (duplicateFilter) rows = rows.filter((r) => r.hasDuplicate);
  if (mismatchFilter) rows = rows.filter((r) => r.hasMismatch);
  if (overdueFilter) rows = rows.filter((r) => r.displayStatus === "overdue");

  const allRowCount = rows.length;
  const pendingReviewCount = rows.filter((row) => row.status === "pending_review").length;
  if (statusFilter !== "all") {
    rows = rows.filter((row) => row.status === statusFilter);
  }

  rows.sort((a, b) => {
    const priorityDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (priorityDiff !== 0) return priorityDiff;
    const dueDateDiff = new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
    if (dueDateDiff !== 0) return dueDateDiff;
    return a.id.localeCompare(b.id);
  });

  const totalRows = rows.length;
  const pageCount = Math.max(1, Math.ceil(totalRows / PAYMENTS_PAGE_SIZE));
  const currentPage = Math.min(requestedPage, pageCount);
  const visibleRows = rows.slice((currentPage - 1) * PAYMENTS_PAGE_SIZE, currentPage * PAYMENTS_PAGE_SIZE);
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, settings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: messages.label }] : undefined}
        title={messages.title}
        description={formatMessage(messages.pendingDescription, { pendingReviewCount: `${pendingReviewCount.toLocaleString("th-TH")}` })}
      />

      <div className="flex min-w-0 flex-col gap-4">
        <BulkApproveBar
          key={visibleRows.map((row) => `${row.id}:${row.slipSubmissionId}:${row.status}:${row.hasDuplicate}:${row.hasMismatch}:${row.transactionNotice}`).join("|")}
          rows={visibleRows}
          cohortCode={cohortCode}
          toolbar={(
            <PaymentFilters
              key={JSON.stringify(queryParams)}
              collections={collections.map((c) => ({ id: String(c._id), title: c.title }))}
              statusCounts={{ pendingReview: pendingReviewCount, all: allRowCount }}
              initial={{
                collectionId,
                status: statusFilter,
                q: queryText,
                duplicate: duplicateFilter,
                mismatch: mismatchFilter,
                overdue: overdueFilter,
              }}
            />
          )}
        />
        <AdminPagination
          basePath={`/admin/${cohortCode}/payments`}
          currentPage={currentPage}
          pageSize={PAYMENTS_PAGE_SIZE}
          totalItems={totalRows}
          itemLabel={messages.entry}
          query={{
            collectionId: collectionId || undefined,
            status: statusFilter || undefined,
            q: queryText || undefined,
            duplicate: duplicateFilter ? "1" : undefined,
            mismatch: mismatchFilter ? "1" : undefined,
            overdue: overdueFilter ? "1" : undefined,
          }}
        />
      </div>
    </AdminPage>
  );
}
