import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExportCsvDialog } from "@/components/admin/export-csv-dialog";
import { ManualResendButton } from "@/components/admin/manual-resend-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { CollectionEditCancelControls, ResumeCollectionCancellationButton } from "@/components/admin/collection-edit-cancel-controls";
import { LockedBatchNotice } from "@/components/admin/locked-batch-notice";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { splitBalanceApplied } from "@/lib/billing/balance-breakdown";
import { formatDateTime } from "@/lib/format-date";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";
import { buildCollectionChartData } from "@/lib/reports/finance-charts";
import { CollectionPaymentTimeline } from "@/components/charts/collection-payment-timeline";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { StatStrip } from "@/components/admin-ui/stat-strip";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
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

  const [payments, appSettings] = await Promise.all([
    PaymentModel.find({ collectionId, groupId }).sort({ createdAt: 1 }).lean(),
    getSettings(),
  ]);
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
          ? [{ href: "/admin", label: "ทุกรุ่น" }, { href: `/admin/${cohortCode}/collections`, label: "รายการเก็บเงิน" }]
          : [{ href: `/admin/${cohortCode}/collections`, label: "รายการเก็บเงิน" }]}
        title={collection.title}
        description={collection.reason ?? `เฉพาะรุ่น ${cohortCode}`}
        meta={(
          <>
            <CollectionStatusBadge status={collection.status as CollectionStatus} />
            {collection.batchId && <Badge variant="outline"><SplitIcon aria-hidden />ข้ามรุ่น</Badge>}
          </>
        )}
        actions={<ExportCsvDialog collectionId={String(collection._id)} cohortCode={cohortCode} />}
      />

      {collection.batchId && !user.isSuperAdmin && <LockedBatchNotice />}

      {collection.status === "cancelled" && (
        <Alert role="status" variant="destructive">
          <AlertDescription className="flex flex-col gap-1">
            <span className="font-medium">รายการนี้ถูกยกเลิกแล้วและถูกแช่แข็ง การชำระเงินและประวัติเดิมยังคงอยู่</span>
            {collection.cancellation?.reason && <span>เหตุผล: {collection.cancellation.reason}</span>}
            <span>ผู้ที่จ่ายเงินสดแล้วจะไม่ได้รับเงินคืนอัตโนมัติ หากมีการคืนเงินจริงให้บันทึกรายจ่ายกองกลางแยกต่างหาก</span>
          </AlertDescription>
        </Alert>
      )}

      {collection.status === "cancelled" && collection.pendingCancellation && (
        <Alert role="status">
          <AlertDescription className="flex flex-col items-start gap-2">
            <span>การคืนเครดิตและยอดค้างยังทำไม่เสร็จ รายการถูกแช่แข็งแล้ว ให้กดดำเนินการต่อเพื่อตรวจและกู้คืนยอดอย่างปลอดภัย</span>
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
        label="สรุปรายการ"
        columns={4}
        caption={`เฉพาะรุ่น ${cohortCode}`}
        items={[
          { label: "จำนวนเงิน/คน", value: <MoneyAmount satang={collection.amountPerMemberSatang} className="text-h2" /> },
          { label: "ครบกำหนด", value: <span className="text-body-sm font-medium">{formatDateTime(collection.dueDate)}</span> },
          { label: "สมาชิก", value: <span className="font-money text-h2">{collection.memberSnapshot.length.toLocaleString("th-TH")}</span> },
          { label: "แจ้งเตือน", value: <span className="text-body-sm font-medium">{collection.notificationSummary?.queued ?? 0} รอคิว · {collection.notificationSummary?.sent ?? 0} ส่งแล้ว</span> },
        ]}
      />

      {collectionChartData && <CollectionPaymentTimeline data={collectionChartData} />}

      <DataPanel title="รายการจ่ายเงิน" count={payments.length} description="ยอดเครดิตและยอดค้างแสดงแยกกันในแต่ละรายการ" footer={`เฉพาะรุ่น ${cohortCode}`}>
        {payments.length === 0 ? (
          <EmptyState icon={ReceiptTextIcon} title="ยังไม่มีรายการจ่ายเงิน" description="รายชื่อสมาชิกและสถานะการจ่ายจะแสดงที่นี่" />
        ) : (
          <>
            <div className="hidden @4xl/page:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>สมาชิก</TableHead>
                    <TableHead className="text-right">ยอดตั้งต้น</TableHead>
                    <TableHead className="text-right">หักเครดิต</TableHead>
                    <TableHead className="text-right">ยอดค้างยกมา</TableHead>
                    <TableHead className="text-right">ยอดที่ต้องจ่าย</TableHead>
                    <TableHead>สถานะ</TableHead>
                    <TableHead className="text-right">การดำเนินการ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((payment) => {
                    const member = nameByStudentRecordId.get(String(payment.studentRecordId));
                    const { creditAppliedSatang, carriedDebtSatang } = splitBalanceApplied(payment.balanceAppliedSatang);
                    return (
                      <TableRow key={String(payment._id)}>
                        <TableCell>
                          <div className="flex flex-col">
                            <span className="font-medium">{member?.name ?? "—"}</span>
                            <span className="font-mono text-caption text-subtle-foreground">{member?.studentId ?? "—"}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right"><MoneyAmount satang={payment.originalAmountSatang} /></TableCell>
                        <TableCell className="text-right text-success-foreground">{creditAppliedSatang === 0 ? "—" : <MoneyAmount satang={creditAppliedSatang} />}</TableCell>
                        <TableCell className="text-right text-destructive">{carriedDebtSatang === 0 ? "—" : <MoneyAmount satang={carriedDebtSatang} />}</TableCell>
                        <TableCell className="text-right"><MoneyAmount satang={payment.netAmountDueSatang} /></TableCell>
                        <TableCell><PaymentStatusBadge status={payment.status as PaymentStatus} dueDate={collection.dueDate} collectionStatus={collection.status} /></TableCell>
                        <TableCell className="text-right">{collection.status !== "cancelled" && <ManualResendButton paymentId={String(payment._id)} cohortCode={cohortCode} />}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <RowCardList className="@4xl/page:hidden">
              {payments.map((payment) => {
                const member = nameByStudentRecordId.get(String(payment.studentRecordId));
                const { creditAppliedSatang, carriedDebtSatang } = splitBalanceApplied(payment.balanceAppliedSatang);
                return (
                  <RowCard
                    key={String(payment._id)}
                    title={member?.name ?? "—"}
                    subtitle={<span className="font-mono">{member?.studentId ?? "—"}</span>}
                    status={<PaymentStatusBadge status={payment.status as PaymentStatus} dueDate={collection.dueDate} collectionStatus={collection.status} />}
                    amount={<MoneyAmount satang={payment.netAmountDueSatang} />}
                  >
                    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 border-y border-border py-3 text-body-sm">
                      <div><dt className="text-caption text-subtle-foreground">ยอดตั้งต้น</dt><dd><MoneyAmount satang={payment.originalAmountSatang} /></dd></div>
                      <div><dt className="text-caption text-subtle-foreground">ยอดที่ต้องจ่าย</dt><dd><MoneyAmount satang={payment.netAmountDueSatang} /></dd></div>
                      <div><dt className="text-caption text-subtle-foreground">หักเครดิต</dt><dd className="text-success-foreground">{creditAppliedSatang === 0 ? "—" : <MoneyAmount satang={creditAppliedSatang} />}</dd></div>
                      <div><dt className="text-caption text-subtle-foreground">ยอดค้างยกมา</dt><dd className="text-destructive">{carriedDebtSatang === 0 ? "—" : <MoneyAmount satang={carriedDebtSatang} />}</dd></div>
                    </dl>
                    {collection.status !== "cancelled" && <ManualResendButton paymentId={String(payment._id)} cohortCode={cohortCode} />}
                  </RowCard>
                );
              })}
            </RowCardList>
          </>
        )}
      </DataPanel>
    </AdminPage>
  );
}
