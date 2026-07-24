import Link from "next/link";
import { auth } from "@/auth";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
import { formatBahtWithUnit } from "@/lib/validation/amount";
import { formatDateTime } from "@/lib/format-date";
import { cn } from "@/lib/utils";
import type { BalanceSourceType, PaymentStatus } from "@/lib/constants";

const SOURCE_TYPE_LABELS: Record<BalanceSourceType, string> = {
  overpayment: "จ่ายเกิน",
  underpayment: "จ่ายขาด",
  credit_applied: "ใช้ยอดคงเหลือ",
  admin_adjustment: "แอดมินปรับยอด",
};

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

function isOverdue(status: PaymentStatus, dueDate: Date): boolean {
  return (status === "unpaid" || status === "rejected") && dueDate.getTime() < Date.now();
}

export default async function MemberDashboardPage() {
  const session = await auth();
  const user = session!.user;

  await dbConnect();
  const [dbUser, payments, balanceHistory] = await Promise.all([
    UserModel.findById(user.id, { balanceSatang: 1 }).lean(),
    PaymentModel.find({ userId: user.id }).lean(),
    MemberBalanceLedgerModel.find({ userId: user.id }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  const balanceSatang = dbUser?.balanceSatang ?? 0;

  const collections = await CollectionModel.find(
    { _id: { $in: payments.map((p) => p.collectionId) } },
    { title: 1, dueDate: 1 }
  ).lean();
  const collectionById = new Map(collections.map((c) => [String(c._id), c]));

  const rows = payments
    .map((payment) => {
      const collection = collectionById.get(String(payment.collectionId));
      const dueDate = collection?.dueDate ?? payment.createdAt;
      const status = payment.status as PaymentStatus;
      return {
        id: String(payment._id),
        title: collection?.title ?? "-",
        dueDate,
        status,
        displayStatus: (isOverdue(status, dueDate) ? "overdue" : status) as PaymentStatus,
        netAmountDueSatang: payment.netAmountDueSatang,
      };
    })
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  const actionable = rows.filter((r) => r.status === "unpaid" || r.status === "rejected");
  const pendingReview = rows.filter((r) => r.status === "pending_review");
  const paidHistory = rows
    .filter((r) => r.status === "paid" || r.status === "paid_by_credit")
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime());

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <div>
        <h1 className="text-xl font-semibold">สวัสดี, {user.name}</h1>
        <p className="text-sm text-muted-foreground">ยินดีต้อนรับเข้าสู่ระบบเก็บเงิน</p>
      </div>

      {actionable.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>รายการที่ต้องจ่าย</CardTitle>
            <CardDescription>เรียงตามวันครบกำหนดใกล้สุด</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {actionable.map((row) => (
              <PaymentRow key={row.id} row={row} />
            ))}
          </CardContent>
        </Card>
      )}

      {pendingReview.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>รอผลตรวจสอบ</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {pendingReview.map((row) => (
              <PaymentRow key={row.id} row={row} />
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>ยอดเครดิต/ค้างชำระ</CardTitle>
          <CardDescription>ยอดสะสมของคุณในระบบ</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-bold">{formatBahtWithUnit(balanceSatang)}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ประวัติยอดคงเหลือ</CardTitle>
          {balanceHistory.length === 0 && <CardDescription>ยังไม่มีรายการ</CardDescription>}
        </CardHeader>
        {balanceHistory.length > 0 && (
          <CardContent className="flex flex-col gap-2">
            {balanceHistory.map((entry) => (
              <div key={String(entry._id)} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
                <span className="flex flex-col">
                  <span className="font-medium">{SOURCE_TYPE_LABELS[entry.sourceType as BalanceSourceType]}</span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(entry.createdAt)}</span>
                </span>
                <span className={entry.amountDeltaSatang < 0 ? "font-medium text-destructive" : "font-medium"}>
                  {entry.amountDeltaSatang > 0 ? "+" : ""}
                  {formatBahtWithUnit(entry.amountDeltaSatang)}
                </span>
              </div>
            ))}
          </CardContent>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ประวัติการจ่ายเงิน</CardTitle>
          {paidHistory.length === 0 && <CardDescription>ยังไม่มีรายการที่จ่ายแล้ว</CardDescription>}
        </CardHeader>
        {paidHistory.length > 0 && (
          <CardContent className="flex flex-col gap-2">
            {paidHistory.map((row) => (
              <PaymentRow key={row.id} row={row} />
            ))}
          </CardContent>
        )}
      </Card>
    </main>
  );
}

function PaymentRow({
  row,
}: {
  row: {
    id: string;
    title: string;
    dueDate: Date;
    displayStatus: PaymentStatus;
    netAmountDueSatang: number;
  };
}) {
  return (
    <Link
      href={`/payments/${row.id}`}
      className={cn(buttonVariants({ variant: "outline" }), "h-auto w-full justify-between gap-3 py-2")}
    >
      <span className="flex flex-col items-start text-left">
        <span className="font-medium">{row.title}</span>
        <span className="text-xs text-muted-foreground">ครบกำหนด {formatDateTime(row.dueDate)}</span>
      </span>
      <span className="flex items-center gap-2">
        <span className="text-sm font-medium">{formatBahtWithUnit(row.netAmountDueSatang)}</span>
        <Badge variant={PAYMENT_STATUS_VARIANTS[row.displayStatus]}>{PAYMENT_STATUS_LABELS[row.displayStatus]}</Badge>
      </span>
    </Link>
  );
}
