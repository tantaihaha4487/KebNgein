import { notFound } from "next/navigation";
import mongoose from "mongoose";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExportCsvDialog } from "@/components/admin/export-csv-dialog";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, PaymentModel } from "@/lib/db/models";
import { getDisplayPaymentStatus } from "@/lib/billing/overdue";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import type { CollectionStatus, PaymentStatus } from "@/lib/constants";

const COLLECTION_STATUS_LABELS: Record<CollectionStatus, string> = {
  draft: "ร่าง",
  active: "กำลังเก็บเงิน",
  completed: "เสร็จสิ้น",
  cancelled: "ยกเลิกแล้ว",
};

const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: "ยังไม่จ่าย",
  pending_review: "รอตรวจสอบ",
  paid: "จ่ายแล้ว",
  paid_by_credit: "จ่ายด้วยเครดิต",
  rejected: "ถูกปฏิเสธ",
  overdue: "เกินกำหนด",
};

const PAYMENT_STATUS_CLASSNAMES: Record<PaymentStatus, string> = {
  unpaid: "",
  pending_review: "bg-warning/15 text-warning-foreground",
  paid: "bg-success/15 text-success",
  paid_by_credit: "bg-success/15 text-success",
  rejected: "",
  overdue: "",
};

const PAYMENT_STATUS_VARIANTS: Record<PaymentStatus, "outline" | "destructive" | "default"> = {
  unpaid: "outline",
  pending_review: "default",
  paid: "default",
  paid_by_credit: "default",
  rejected: "destructive",
  overdue: "destructive",
};

export default async function AdminCollectionDetailPage({
  params,
}: {
  params: Promise<{ collectionId: string }>;
}) {
  const { collectionId } = await params;
  if (!mongoose.isValidObjectId(collectionId)) notFound();

  await dbConnect();
  const collection = await CollectionModel.findById(collectionId).lean();
  if (!collection) notFound();

  const payments = await PaymentModel.find({ collectionId }).sort({ createdAt: 1 }).lean();
  const nameByStudentRecordId = new Map(collection.memberSnapshot.map((m) => [String(m.studentRecordId), m]));

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{collection.title}</h1>
        <ExportCsvDialog collectionId={String(collection._id)} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>รายละเอียด</CardTitle>
          {collection.reason && <CardDescription>{collection.reason}</CardDescription>}
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div>
            <p className="text-muted-foreground">จำนวนเงิน/คน</p>
            <p className="font-medium">{formatBahtWithUnit(collection.amountPerMemberSatang)}</p>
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
            <p className="font-medium">{COLLECTION_STATUS_LABELS[collection.status as CollectionStatus]}</p>
          </div>
        </CardContent>
      </Card>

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
                <TableHead>ปรับเครดิต/หนี้</TableHead>
                <TableHead>ยอดที่ต้องจ่าย</TableHead>
                <TableHead>สถานะ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payments.map((payment) => {
                const member = nameByStudentRecordId.get(String(payment.studentRecordId));
                const status = getDisplayPaymentStatus(payment.status as PaymentStatus, collection.dueDate);
                return (
                  <TableRow key={String(payment._id)}>
                    <TableCell>{member?.name ?? "-"}</TableCell>
                    <TableCell>{member?.studentId ?? "-"}</TableCell>
                    <TableCell>{formatBahtWithUnit(payment.originalAmountSatang)}</TableCell>
                    <TableCell>
                      {payment.balanceAppliedSatang === 0 ? "-" : formatBahtWithUnit(payment.balanceAppliedSatang)}
                    </TableCell>
                    <TableCell>{formatBahtWithUnit(payment.netAmountDueSatang)}</TableCell>
                    <TableCell>
                      <Badge variant={PAYMENT_STATUS_VARIANTS[status]} className={PAYMENT_STATUS_CLASSNAMES[status]}>
                        {PAYMENT_STATUS_LABELS[status]}
                      </Badge>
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
