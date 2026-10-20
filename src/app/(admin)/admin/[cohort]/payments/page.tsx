import { requireCohortAdminPage } from "@/lib/auth/page-session";
import mongoose from "mongoose";
import { PaymentFilters } from "@/components/admin/payment-filters";
import { BulkApproveBar, type BulkPaymentRow } from "@/components/admin/bulk-approve-bar";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { isOverdue } from "@/lib/billing/overdue";
import type { PaymentStatus } from "@/lib/constants";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";

const STATUS_PRIORITY: Record<PaymentStatus, number> = {
  pending_review: 0,
  unpaid: 1,
  rejected: 1,
  overdue: 1,
  paid: 2,
  paid_by_credit: 2,
};

type SearchParams = {
  collectionId?: string;
  status?: string;
  q?: string;
  duplicate?: string;
  mismatch?: string;
  overdue?: string;
};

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
  if (queryParams.collectionId && mongoose.isValidObjectId(queryParams.collectionId)) {
    mongoFilter.collectionId = queryParams.collectionId;
  }
  if (queryParams.status) {
    mongoFilter.status = queryParams.status;
  }

  const payments = await PaymentModel.find(mongoFilter).lean();

  const activeSlipIds = payments.map((p) => p.activeSlipSubmissionId).filter((id): id is NonNullable<typeof id> => !!id);
  const activeSlips = await SlipSubmissionModel.find(
    { _id: { $in: activeSlipIds }, groupId },
    { paymentId: 1, submittedPaidAmountSatang: 1 }
  ).lean();
  const activeSlipByPaymentId = new Map(activeSlips.map((s) => [String(s.paymentId), s]));

  const query = queryParams.q?.trim().toLowerCase() ?? "";

  let rows: BulkPaymentRow[] = payments.map((payment) => {
    const collection = collectionById.get(String(payment.collectionId));
    const member = collection?.memberSnapshot?.find((m) => String(m.studentRecordId) === String(payment.studentRecordId));
    const activeSlip = activeSlipByPaymentId.get(String(payment._id));
    const status = payment.status as PaymentStatus;
    const dueDate = collection?.dueDate ?? payment.createdAt;
    const displayStatus: PaymentStatus = isOverdue(status, dueDate) ? "overdue" : status;
    const hasMismatch = activeSlip != null && activeSlip.submittedPaidAmountSatang !== payment.netAmountDueSatang;
    const hasDuplicate = payment.duplicateWarning?.imageHash || payment.duplicateWarning?.referenceId;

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
    };
  });

  if (query) {
    rows = rows.filter(
      (r) => r.memberName.toLowerCase().includes(query) || r.studentId.toLowerCase().includes(query)
    );
  }
  if (queryParams.duplicate === "1") rows = rows.filter((r) => r.hasDuplicate);
  if (queryParams.mismatch === "1") rows = rows.filter((r) => r.hasMismatch);
  if (queryParams.overdue === "1") rows = rows.filter((r) => r.displayStatus === "overdue");

  rows.sort((a, b) => {
    const priorityDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (priorityDiff !== 0) return priorityDiff;
    return new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime();
  });

  const pendingCount = rows.filter((row) => row.status === "pending_review").length;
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
        crumbs={user.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title="ตรวจสอบสลิป"
        description={`${rows.length.toLocaleString("th-TH")} รายการ · รอตรวจสอบ ${pendingCount.toLocaleString("th-TH")} รายการ`}
      />

      <BulkApproveBar
        key={rows.map((row) => `${row.id}:${row.slipSubmissionId}:${row.status}:${row.hasDuplicate}:${row.hasMismatch}`).join("|")}
        rows={rows}
        cohortCode={cohortCode}
        toolbar={(
          <PaymentFilters
            key={JSON.stringify(queryParams)}
            collections={collections.map((c) => ({ id: String(c._id), title: c.title }))}
            initial={{
              collectionId: queryParams.collectionId ?? "",
              status: queryParams.status ?? "",
              q: queryParams.q ?? "",
              duplicate: queryParams.duplicate === "1",
              mismatch: queryParams.mismatch === "1",
              overdue: queryParams.overdue === "1",
            }}
          />
        )}
      />
    </AdminPage>
  );
}
