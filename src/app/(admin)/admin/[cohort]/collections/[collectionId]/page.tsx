import { requireCohortAdminPage } from "@/lib/auth/page-session";
import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { MoneyAmount } from "@/components/ui/money-amount";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExportCsvDialog } from "@/components/admin/export-csv-dialog";
import { ManualResendButton } from "@/components/admin/manual-resend-button";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";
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

  const payments = await PaymentModel.find({ collectionId, groupId }).sort({ createdAt: 1 }).lean();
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
  const nameByStudentRecordId = new Map(collection.memberSnapshot.map((m) => [String(m.studentRecordId), m]));
  const editDraft = collection.pendingEdit?.after ?? collection;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={adminCohort.status} />
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="font-heading text-h2 text-foreground">{collection.title}</h1>
          {collection.batchId && <Badge variant="outline">ข้ามรุ่น</Badge>}
        </div>
        <ExportCsvDialog collectionId={String(collection._id)} cohortCode={cohortCode} />
      </div>

      {collection.batchId && !user.isSuperAdmin && <LockedBatchNotice />}

      {collection.status === "cancelled" && (
        <Alert role="status" className="border-destructive/30 bg-destructive/[0.06]">
          <AlertDescription className="flex flex-col gap-1 text-destructive-hover">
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

      <Card>
        <CardHeader>
          <CardTitle>รายละเอียด</CardTitle>
          {collection.reason && <CardDescription>{collection.reason}</CardDescription>}
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div>
            <p className="text-muted-foreground">จำนวนเงิน/คน</p>
            <p className="font-medium"><MoneyAmount satang={collection.amountPerMemberSatang} /></p>
          </div>
          <div>
            <p className="text-muted-foreground">ครบกำหนด</p>
            <p className="font-medium">{formatDateTime(collection.dueDate)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">สมาชิก</p>
            <p className="font-medium">{collection.memberSnapshot.length} คน</p>
          </div>
          <div>
            <p className="text-muted-foreground">สถานะ</p>
            <CollectionStatusBadge status={collection.status as CollectionStatus} />
          </div>
        </CardContent>
      </Card>

      {collectionChartData && <CollectionPaymentTimeline data={collectionChartData} />}

      <Card>
        <CardHeader>
          <CardTitle>รายการจ่ายเงิน ({payments.length})</CardTitle>
          <CardDescription>
            แจ้งเตือนคิว {collection.notificationSummary?.queued ?? 0} รายการ ส่งแล้ว{" "}
            {collection.notificationSummary?.sent ?? 0} รายการ
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ชื่อ</TableHead>
                <TableHead>รหัสนักศึกษา</TableHead>
                <TableHead>ยอดตั้งต้น</TableHead>
                <TableHead>หักเครดิต</TableHead>
                <TableHead>ยอดค้างยกมา</TableHead>
                <TableHead>ยอดที่ต้องจ่าย</TableHead>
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
                    <TableCell>{member?.name ?? "-"}</TableCell>
                    <TableCell>{member?.studentId ?? "-"}</TableCell>
                    <TableCell><MoneyAmount satang={payment.originalAmountSatang} /></TableCell>
                    <TableCell className={creditAppliedSatang > 0 ? "text-success-foreground" : undefined}>
                      {creditAppliedSatang === 0 ? "-" : <MoneyAmount satang={-creditAppliedSatang} />}
                    </TableCell>
                    <TableCell className={carriedDebtSatang > 0 ? "text-destructive" : undefined}>
                      {carriedDebtSatang === 0 ? "-" : <MoneyAmount satang={carriedDebtSatang} showPlus />}
                    </TableCell>
                    <TableCell><MoneyAmount satang={payment.netAmountDueSatang} /></TableCell>
                    <TableCell>
                      <PaymentStatusBadge
                        status={payment.status as PaymentStatus}
                        dueDate={collection.dueDate}
                        collectionStatus={collection.status}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      {collection.status !== "cancelled" && (
                        <ManualResendButton paymentId={String(payment._id)} cohortCode={cohortCode} />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
