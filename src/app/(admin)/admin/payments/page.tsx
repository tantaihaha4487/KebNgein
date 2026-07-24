import Link from "next/link";
import mongoose from "mongoose";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PaymentFilters } from "@/components/admin/payment-filters";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel, SlipSubmissionModel } from "@/lib/db/models";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { cn } from "@/lib/utils";
import type { PaymentStatus } from "@/lib/constants";

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "ยังไม่จ่าย",
  pending_review: "รอตรวจสอบ",
  paid: "จ่ายแล้ว",
  paid_by_credit: "จ่ายด้วยเครดิต",
  rejected: "ถูกปฏิเสธ",
  overdue: "เกินกำหนด",
};

const PAYMENT_STATUS_VARIANTS: Record<PaymentStatus, "outline" | "destructive" | "default"> = {
  unpaid: "outline",
  pending_review: "default",
  paid: "default",
  paid_by_credit: "default",
  rejected: "destructive",
  overdue: "destructive",
};

const STATUS_PRIORITY: Record<PaymentStatus, number> = {
  pending_review: 0,
  unpaid: 1,
  rejected: 1,
  overdue: 1,
  paid: 2,
  paid_by_credit: 2,
};

function isOverdue(status: PaymentStatus, dueDate: Date): boolean {
  return (status === "unpaid" || status === "rejected") && dueDate.getTime() < Date.now();
}

type SearchParams = {
  collectionId?: string;
  status?: string;
  q?: string;
  duplicate?: string;
  mismatch?: string;
  overdue?: string;
};

/** Requirement §17.2/§17.3: pending slip reviews first, with filters for collection/status/member/duplicate/mismatch/overdue. */
export default async function AdminPaymentsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;

  await dbConnect();
  const collections = await CollectionModel.find({}, { title: 1, memberSnapshot: 1, dueDate: 1 }).sort({ createdAt: -1 }).lean();
  const collectionById = new Map(collections.map((c) => [String(c._id), c]));

  const mongoFilter: Record<string, unknown> = {};
  if (params.collectionId && mongoose.isValidObjectId(params.collectionId)) {
    mongoFilter.collectionId = params.collectionId;
  }
  if (params.status) {
    mongoFilter.status = params.status;
  }

  const payments = await PaymentModel.find(mongoFilter).lean();

  const activeSlipIds = payments.map((p) => p.activeSlipSubmissionId).filter((id): id is NonNullable<typeof id> => !!id);
  const activeSlips = await SlipSubmissionModel.find(
    { _id: { $in: activeSlipIds } },
    { paymentId: 1, submittedPaidAmountSatang: 1 }
  ).lean();
  const activeSlipByPaymentId = new Map(activeSlips.map((s) => [String(s.paymentId), s]));

  const query = params.q?.trim().toLowerCase() ?? "";

  let rows = payments.map((payment) => {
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
      status,
      displayStatus,
      dueDate,
      hasMismatch,
      hasDuplicate,
    };
  });

  if (query) {
    rows = rows.filter(
      (r) => r.memberName.toLowerCase().includes(query) || r.studentId.toLowerCase().includes(query)
    );
  }
  if (params.duplicate === "1") rows = rows.filter((r) => r.hasDuplicate);
  if (params.mismatch === "1") rows = rows.filter((r) => r.hasMismatch);
  if (params.overdue === "1") rows = rows.filter((r) => r.displayStatus === "overdue");

  rows.sort((a, b) => {
    const priorityDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (priorityDiff !== 0) return priorityDiff;
    return a.dueDate.getTime() - b.dueDate.getTime();
  });

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <h1 className="text-xl font-semibold">ตรวจสอบสลิป</h1>

      <PaymentFilters
        collections={collections.map((c) => ({ id: String(c._id), title: c.title }))}
        initial={{
          collectionId: params.collectionId ?? "",
          status: params.status ?? "",
          q: params.q ?? "",
          duplicate: params.duplicate === "1",
          mismatch: params.mismatch === "1",
          overdue: params.overdue === "1",
        }}
      />

      <Card>
        <CardHeader>
          <CardTitle>รายการ ({rows.length})</CardTitle>
          <CardDescription>รายการที่รอตรวจสอบจะแสดงก่อนเสมอ</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>รายการเก็บเงิน</TableHead>
                <TableHead>ชื่อ</TableHead>
                <TableHead>รหัสนักศึกษา</TableHead>
                <TableHead>ยอดที่ต้องจ่าย</TableHead>
                <TableHead>ยอดที่แจ้ง</TableHead>
                <TableHead>สถานะ</TableHead>
                <TableHead className="text-right">การดำเนินการ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.collectionTitle}</TableCell>
                  <TableCell>{row.memberName}</TableCell>
                  <TableCell>{row.studentId}</TableCell>
                  <TableCell>{formatBahtWithUnit(row.netAmountDueSatang)}</TableCell>
                  <TableCell>
                    {row.submittedPaidAmountSatang == null ? (
                      "-"
                    ) : (
                      <span className={row.hasMismatch ? "font-medium text-destructive" : ""}>
                        {formatBahtWithUnit(row.submittedPaidAmountSatang)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      <Badge variant={PAYMENT_STATUS_VARIANTS[row.displayStatus]}>
                        {PAYMENT_STATUS_LABELS[row.displayStatus]}
                      </Badge>
                      {row.hasDuplicate && <Badge variant="destructive">สงสัยซ้ำ</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Link href={`/admin/payments/${row.id}`} className={cn(buttonVariants({ size: "sm", variant: "outline" }))}>
                      ดูรายละเอียด
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
