import { adminAdminCohortCollectionsCollectionIdPageMessages as messages } from "@/i18n/messages/th/admin/app";

import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { CollectionStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { ExportCsvDialog } from "@/components/admin/export-csv-dialog";
import { NotifyUnpaidButton } from "@/components/admin/notify-unpaid-button";
import { CollectionPaymentRoster } from "@/components/admin/collection-payment-roster";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { CollectionEditCancelControls, ResumeCollectionCancellationButton } from "@/components/admin/collection-edit-cancel-controls";
import { LockedBatchNotice } from "@/components/admin/locked-batch-notice";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel, PaymentModel } from "@/lib/db/models";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { formatDateTime } from "@/lib/format-date";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";
import { buildCollectionChartData } from "@/lib/reports/finance-charts";
import { CollectionPaymentTimeline } from "@/components/charts/collection-payment-timeline";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { StatStrip } from "@/components/admin-ui/stat-strip";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { EmptyState } from "@/components/ui/empty-state";
import { ReceiptTextIcon, SplitIcon } from "lucide-react";
import { getSettings } from "@/lib/settings/get-settings";
import { formatCohortLabel } from "@/lib/cohorts/label";

export default async function AdminCollectionDetailPage({
  params,
}: {
  params: Promise<{ cohort: string; collectionId: string }>;
}) {
  const { cohort: cohortCode, collectionId } = await params;
  const { cohort: adminCohort, groupId, user } = await requireCohortAdminPage(cohortCode);
  if (!mongoose.isValidObjectId(collectionId)) notFound();

  await dbConnect();
  const collection = await CollectionModel.findOne({ _id: collectionId, groupId }).lean();
  if (!collection) notFound();

  const [payments, appSettings, notifiedPaymentIds] = await Promise.all([
    PaymentModel.find({ collectionId, groupId }).sort({ createdAt: 1 }).lean(),
    getSettings(),
    NotificationJobModel.distinct("paymentId", {
      groupId,
      collectionId,
      type: "collection_notice",
    }),
  ]);
  const notifiedSet = new Set(notifiedPaymentIds.map((id) => String(id)));
  const unnotifiedUnpaidCount = payments.filter(
    (payment) =>
      (payment.status === "unpaid" || payment.status === "rejected") &&
      payment.netAmountDueSatang > 0 &&
      !payment.balanceInitializationPending &&
      !notifiedSet.has(String(payment._id)),
  ).length;
  const collectionChartData =
    collection.status === "active" ||
    collection.status === "completed" ||
    collection.status === "cancelled"
      ? buildCollectionChartData(
          { status: collection.status, dueDate: collection.dueDate },
          payments.map((payment) => ({
            status: payment.status as PaymentStatus,
            netAmountDueSatang: payment.netAmountDueSatang,
            paidAmountSatang: payment.paidAmountSatang,
            reviewedAt: payment.reviewedAt,
            updatedAt: payment.updatedAt,
          })),
        )
      : null;
  const nameByStudentRecordId = new Map(collection.memberSnapshot.map((member) => [String(member.studentRecordId), member]));
  const rosterRows = payments.map((payment) => {
    const member = nameByStudentRecordId.get(String(payment.studentRecordId));
    const { creditAppliedSatang, carriedDebtSatang } = splitBalanceApplied(payment.balanceAppliedSatang);
    return {
      id: String(payment._id),
      memberName: member?.name ?? "—",
      studentId: member?.studentId ?? "—",
      originalAmountSatang: payment.originalAmountSatang,
      creditAppliedSatang,
      carriedDebtSatang,
      netAmountDueSatang: payment.netAmountDueSatang,
      status: payment.status as PaymentStatus,
    };
  });
  const editDraft = collection.pendingEdit?.after ?? collection;
  const scope = {
    kind: "cohort" as const,
    cohortCode: adminCohort.cohortCode,
    label: formatCohortLabel(adminCohort, appSettings.currentAcademicYear),
    status: adminCohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={user.isSuperAdmin
          ? [{ href: "/admin", label: messages.label }, { href: `/admin/${cohortCode}/collections`, label: messages.collection }]
          : [{ href: `/admin/${cohortCode}/collections`, label: messages.collection }]}
        title={collection.title}
        description={collection.reason || undefined}
        meta={(
          <>
            <CollectionStatusBadge status={collection.status as CollectionStatus} />
            {collection.batchId && <Badge variant="outline"><SplitIcon aria-hidden />{messages.meta}</Badge>}
          </>
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {collection.status !== "cancelled" && (
              <NotifyUnpaidButton
                cohortCode={cohortCode}
                collectionId={String(collection._id)}
                unnotifiedUnpaidCount={unnotifiedUnpaidCount}
                emailSendingEnabled={appSettings.emailSendingEnabled}
              />
            )}
            <ExportCsvDialog collectionId={String(collection._id)} cohortCode={cohortCode} />
          </div>
        }
      />

      {collection.batchId && !user.isSuperAdmin && <LockedBatchNotice />}

      {collection.status === "cancelled" && (
        <Alert role="status" variant="destructive">
          <AlertDescription className="flex flex-col gap-1">
            <span className="font-medium">{messages.cancel}</span>
            {collection.cancellation?.reason && <span>{messages.copy}{collection.cancellation.reason}</span>}
            <span>{messages.copy2}</span>
          </AlertDescription>
        </Alert>
      )}

      {collection.status === "cancelled" && collection.pendingCancellation && (
        <Alert role="status">
          <AlertDescription className="flex flex-col items-start gap-2">
            <span>{messages.copy3}</span>
            {(!collection.batchId || user.isSuperAdmin) && (
              <ResumeCollectionCancellationButton
                cohortCode={cohortCode}
                collectionId={String(collection._id)}
                reason={collection.pendingCancellation.reason}
                previewHash={collection.pendingCancellation.previewHash}
              />
            )}
          </AlertDescription>
        </Alert>
      )}

      {collection.status === "active" && (!collection.batchId || user.isSuperAdmin) && (
        <CollectionEditCancelControls
          cohortCode={cohortCode}
          collectionId={String(collection._id)}
          title={editDraft.title}
          reason={editDraft.reason ?? null}
          dueDate={editDraft.dueDate.toISOString()}
          amountPerMemberSatang={editDraft.amountPerMemberSatang}
          urgent={collection.type === "urgent"}
          editRecoveryPending={Boolean(collection.pendingEdit)}
        />
      )}

      <StatStrip
        elevated
        label={messages.label2}
        columns={4}
        items={[
          { label: messages.label3, value: <MoneyAmount satang={collection.amountPerMemberSatang} className="text-h2" /> },
          { label: messages.label4, value: <span className="text-body-sm font-medium">{formatDateTime(collection.dueDate)}</span> },
          { label: messages.members, value: <span className="font-money text-h2">{collection.memberSnapshot.length.toLocaleString("th-TH")}</span> },
          { label: messages.label5, value: <span className="text-body-sm font-medium">{collection.notificationSummary?.queued ?? 0}{messages.pending}{collection.notificationSummary?.sent ?? 0}{messages.submit}</span> },
        ]}
      />

      {collectionChartData && <CollectionPaymentTimeline data={collectionChartData} />}

      <DataPanel title={messages.title} count={payments.length}>
        {payments.length === 0 ? (
          <EmptyState icon={ReceiptTextIcon} title={messages.title2} />
        ) : (
          <CollectionPaymentRoster
            rows={rosterRows}
            cohortCode={cohortCode}
            dueDate={collection.dueDate.toISOString()}
            collectionStatus={collection.status as CollectionStatus}
          />
        )}
      </DataPanel>
    </AdminPage>
  );
}
