import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRightIcon, HistoryIcon, InboxIcon, WalletIcon } from "lucide-react";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { AnimatedNumber } from "@/components/motion/animated-number";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { Pressable } from "@/components/motion/pressable";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
import { isOverdue } from "@/lib/billing/overdue";
import { formatDateTime } from "@/lib/format-date";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { getCohortById } from "@/lib/cohorts";
import { formatCohortFundLabel } from "@/components/member/fund-label";
import { cn } from "@/lib/utils";
import type { BalanceSourceType, CollectionStatus, PaymentStatus } from "@/lib/constants";

const SOURCE_TYPE_LABELS: Record<BalanceSourceType, string> = {
  overpayment: "จ่ายเกิน",
  underpayment: "จ่ายขาด",
  credit_applied: "ใช้ยอดคงเหลือ",
  collection_cancelled: "คืนยอดจากรายการที่ยกเลิก",
  admin_adjustment: "แอดมินปรับยอด",
};

export default async function MemberDashboardPage() {
  const user = await requireActiveMemberPage();
  if (!user.groupId) notFound();

  await dbConnect();
  const [dbUser, payments, balanceHistory, treasurySummary, cohort] = await Promise.all([
    UserModel.findById(user.id, { balanceSatang: 1 }).lean(),
    PaymentModel.find({ groupId: user.groupId, userId: user.id }).lean(),
    MemberBalanceLedgerModel.find({ groupId: user.groupId, userId: user.id }).sort({ createdAt: -1 }).limit(20).lean(),
    getTreasurySummary(user.groupId),
    getCohortById(user.groupId),
  ]);
  if (!cohort) notFound();
  const balanceSatang = dbUser?.balanceSatang ?? 0;

  const collections = await CollectionModel.find(
    { _id: { $in: payments.map((p) => p.collectionId) }, groupId: user.groupId },
    { title: 1, dueDate: 1, status: 1 }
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
        collectionStatus: (collection?.status ?? "active") as CollectionStatus,
        netAmountDueSatang: payment.netAmountDueSatang,
      };
    })
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  const actionable = rows.filter((r) => r.collectionStatus !== "cancelled" && (r.status === "unpaid" || r.status === "rejected"));
  const totalOwedSatang = actionable.reduce((sum, r) => sum + r.netAmountDueSatang, 0);
  const overdueCount = actionable.filter((r) => isOverdue(r.status, r.dueDate)).length;
  const pendingReview = rows.filter((r) => r.collectionStatus !== "cancelled" && r.status === "pending_review");
  const cancelledRows = rows.filter((r) => r.collectionStatus === "cancelled");
  const paidHistory = rows
    .filter((r) => r.collectionStatus !== "cancelled" && (r.status === "paid" || r.status === "paid_by_credit"))
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime());

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <FadeIn>
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-h2 text-foreground">สวัสดี, {user.name}</h1>
          <p className="text-body-sm text-subtle-foreground">ยินดีต้อนรับเข้าสู่ระบบเก็บเงิน</p>
        </div>
      </FadeIn>

      {/*
        The balance card is the answer the user came for, so it leads the page and is the
        one elevated surface on the screen. Everything below it stays flat — elevation only
        reads as hierarchy while it stays scarce.
      */}
      <FadeIn delay={0.05}>
        <Card variant="elevated">
          <CardHeader>
            <CardTitle>เครดิตและยอดยกมาของคุณ</CardTitle>
            <CardDescription>เครดิตบวกใช้ลดรายการใหม่ ส่วนยอดติดลบคือยอดที่ยกมาจากรอบก่อน</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-caption text-subtle-foreground">
              {balanceSatang < 0 ? "ยอดค้างที่ยกมา" : "เครดิตคงเหลือ"}
            </p>
            <AnimatedNumber
              satang={balanceSatang}
              className={cn(
                "text-display",
                balanceSatang < 0 ? "text-destructive" : "text-foreground"
              )}
            />
            {totalOwedSatang > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-destructive/[0.06] px-3 py-2 text-body-sm text-destructive-hover">
                <span className="font-medium">
                  ยอดรวมที่ต้องจ่าย <MoneyAmount satang={totalOwedSatang} />
                </span>
                <span className="text-destructive-hover/80">
                  จาก {actionable.length} รายการ
                  {overdueCount > 0 ? ` (เกินกำหนดแล้ว ${overdueCount} รายการ)` : ""}
                </span>
              </div>
            )}
          </CardContent>
        </Card>
      </FadeIn>

      {actionable.length > 0 && (
        <FadeIn delay={0.1}>
          <Card>
            <CardHeader>
              <CardTitle>รายการที่ต้องจ่าย</CardTitle>
              <CardDescription>เรียงตามวันครบกำหนดใกล้สุด</CardDescription>
            </CardHeader>
            <CardContent>
              <StaggerList className="gap-2">
                {actionable.map((row) => (
                  <StaggerItem key={row.id}>
                    <PaymentRow row={row} />
                  </StaggerItem>
                ))}
              </StaggerList>
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {pendingReview.length > 0 && (
        <FadeIn delay={0.15}>
          <Card>
            <CardHeader>
              <CardTitle>รอผลตรวจสอบ</CardTitle>
              <CardDescription>แอดมินกำลังตรวจสลิปของคุณ ไม่ต้องดำเนินการเพิ่ม</CardDescription>
            </CardHeader>
            <CardContent>
              <StaggerList className="gap-2">
                {pendingReview.map((row) => (
                  <StaggerItem key={row.id}>
                    <PaymentRow row={row} />
                  </StaggerItem>
                ))}
              </StaggerList>
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {cancelledRows.length > 0 && (
        <FadeIn delay={0.18}>
          <Card>
            <CardHeader>
              <CardTitle>รายการที่ยกเลิกแล้ว</CardTitle>
              <CardDescription>รายการเหล่านี้ไม่รวมในยอดค้างหรือจำนวนรายการเกินกำหนด</CardDescription>
            </CardHeader>
            <CardContent>
              <StaggerList className="gap-2">
                {cancelledRows.map((row) => (
                  <StaggerItem key={row.id}><PaymentRow row={row} /></StaggerItem>
                ))}
              </StaggerList>
            </CardContent>
          </Card>
        </FadeIn>
      )}

      {rows.length === 0 && (
        <FadeIn delay={0.2}>
          <Card>
            <CardHeader>
              <CardTitle>รายการเก็บเงิน</CardTitle>
            </CardHeader>
            <CardContent>
              <EmptyState
                icon={InboxIcon}
                title="ยังไม่มีรายการที่ต้องชำระ"
                description="ตอนนี้ยังไม่มีรายการเก็บเงิน เมื่อแอดมินเปิดรายการใหม่ ระบบจะแจ้งทางอีเมลและแสดงรายการไว้ที่นี่"
                className="py-6"
              />
            </CardContent>
          </Card>
        </FadeIn>
      )}

      <FadeIn delay={0.2}>
        <Link href="/balance" className="block rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/25">
          <Card className="transition-colors hover:border-primary hover:shadow-sm">
            <CardHeader>
              <CardTitle>{formatCohortFundLabel(cohort.cohortCode)}</CardTitle>
              <CardDescription>ยอดรวมของกองกลางรุ่นนี้ ไม่ใช่เครดิตหรือยอดค้างของคุณ</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3">
              <MoneyAmount
                satang={treasurySummary.centralBalanceSatang}
                className={cn(
                  "text-h2",
                  treasurySummary.centralBalanceSatang < 0 ? "text-destructive" : "text-foreground"
                )}
              />
              <span className="text-body-sm font-medium text-accent">ดูรายละเอียด →</span>
            </CardContent>
          </Card>
        </Link>
      </FadeIn>

      <FadeIn delay={0.25}>
        <Card>
          <CardHeader>
            <CardTitle>ประวัติยอดคงเหลือ</CardTitle>
          </CardHeader>
          <CardContent>
            {balanceHistory.length === 0 ? (
              <EmptyState
                icon={WalletIcon}
                title="ยังไม่มีรายการ"
                description="เมื่อมีการจ่ายเกิน จ่ายขาด หรือแอดมินปรับยอด รายการจะแสดงที่นี่"
                className="py-6"
              />
            ) : (
              <StaggerList className="gap-2">
                {balanceHistory.map((entry) => {
                  const delta = entry.amountDeltaSatang;
                  return (
                    <StaggerItem key={String(entry._id)}>
                      <div className="flex items-center justify-between gap-3 rounded-md border border-border px-4 py-3">
                        <span className="flex flex-col gap-0.5">
                          <span className="text-body-sm font-medium text-foreground">
                            {SOURCE_TYPE_LABELS[entry.sourceType as BalanceSourceType]}
                          </span>
                          <span className="text-caption text-subtle-foreground">
                            {formatDateTime(entry.createdAt)}
                          </span>
                        </span>
                        <MoneyAmount
                          satang={delta}
                          showPlus
                          className={cn(
                            "text-body-sm font-medium",
                            delta < 0 ? "text-destructive" : "text-success-foreground"
                          )}
                        />
                      </div>
                    </StaggerItem>
                  );
                })}
              </StaggerList>
            )}
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.25}>
        <Card>
          <CardHeader>
            <CardTitle>ประวัติการจ่ายเงิน</CardTitle>
          </CardHeader>
          <CardContent>
            {paidHistory.length === 0 ? (
              <EmptyState
                icon={HistoryIcon}
                title="ยังไม่มีรายการที่จ่ายแล้ว"
                description="รายการที่ชำระเรียบร้อยจะถูกเก็บไว้ที่นี่"
                className="py-6"
              />
            ) : (
              <StaggerList className="gap-2">
                {paidHistory.map((row) => (
                  <StaggerItem key={row.id}>
                    <PaymentRow row={row} />
                  </StaggerItem>
                ))}
              </StaggerList>
            )}
          </CardContent>
        </Card>
      </FadeIn>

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
    status: PaymentStatus;
    collectionStatus: CollectionStatus;
    netAmountDueSatang: number;
  };
}) {
  return (
    <Pressable>
      <Link
        href={`/payments/${row.id}`}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border bg-card px-4 py-3 transition-colors outline-none hover:border-primary hover:shadow-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
      >
        <span className="flex min-w-0 flex-col items-start gap-1 text-left">
          <span className="w-full min-w-0 truncate text-body-sm font-medium text-foreground">{row.title}</span>
          <span className="text-caption text-subtle-foreground">
            {row.collectionStatus === "cancelled" ? "รายการนี้ถูกยกเลิกแล้ว" : `ครบกำหนด ${formatDateTime(row.dueDate)}`}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-3">
          <span className="flex flex-col items-end gap-1">
            <MoneyAmount satang={row.netAmountDueSatang} className="text-body-sm font-medium text-foreground" />
            {row.collectionStatus === "cancelled"
              ? <CollectionStatusBadge status="cancelled" />
              : <PaymentStatusBadge status={row.status} dueDate={row.dueDate} />}
          </span>
          <ChevronRightIcon className="size-4 text-subtle-foreground" aria-hidden />
        </span>
      </Link>
    </Pressable>
  );
}
