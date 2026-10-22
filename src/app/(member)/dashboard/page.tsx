import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRightIcon, HistoryIcon, InboxIcon, LandmarkIcon, WalletIcon } from "lucide-react";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { CollectionStatusBadge, PaymentStatusBadge } from "@/components/ui/status-badge";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { Pressable } from "@/components/motion/pressable";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, MemberBalanceLedgerModel, PaymentModel, UserModel } from "@/lib/db/models";
import { isOverdue } from "@/lib/billing/overdue";
import { formatDateTime } from "@/lib/format-date";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { getCohortById } from "@/lib/cohorts";
import { CohortBadge } from "@/components/cohort/cohort-badge";
import { getSettings } from "@/lib/settings/get-settings";
import { formatMemberFundLabel } from "@/components/member/fund-label";
import { cn } from "@/lib/utils";
import type { BalanceSourceType, CollectionStatus, PaymentStatus } from "@/lib/constants";

const SOURCE_TYPE_LABELS: Record<BalanceSourceType, string> = {
  overpayment: "จ่ายเกิน",
  underpayment: "จ่ายขาด",
  credit_applied: "ใช้เครดิต",
  collection_cancelled: "คืนยอดจากรายการที่ยกเลิก",
  admin_adjustment: "แอดมินปรับยอด",
};

export default async function MemberDashboardPage() {
  const user = await requireActiveMemberPage();
  if (!user.groupId) notFound();

  await dbConnect();
  const [dbUser, payments, balanceHistory, treasurySummary, cohort, settings] = await Promise.all([
    UserModel.findById(user.id, { balanceSatang: 1 }).lean(),
    PaymentModel.find({ groupId: user.groupId, userId: user.id }).lean(),
    MemberBalanceLedgerModel.find({ groupId: user.groupId, userId: user.id }).sort({ createdAt: -1 }).lean(),
    getTreasurySummary(user.groupId),
    getCohortById(user.groupId),
    getSettings(),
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
  // Each payment's net amount already includes the credit/debt snapshot taken when that
  // collection was created. A balance still on the user belongs to a later collection.
  const totalOwedSatang = actionable.reduce((sum, r) => sum + r.netAmountDueSatang, 0);
  const overdueCount = actionable.filter((r) => isOverdue(r.status, r.dueDate)).length;
  const pendingReview = rows.filter((r) => r.collectionStatus !== "cancelled" && r.status === "pending_review");
  const cancelledRows = rows.filter((r) => r.collectionStatus === "cancelled");
  const paidHistory = rows
    .filter((r) => r.collectionStatus !== "cancelled" && (r.status === "paid" || r.status === "paid_by_credit"))
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime());
  const renderBalanceHistory = (entries: typeof balanceHistory) => (
    <StaggerList className="gap-2">
      {entries.map((entry) => {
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
  );

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <FadeIn>
        <div className="flex flex-col items-start gap-3">
          <h1 className="font-heading text-h2 text-foreground">ภาพรวม</h1>
          <div role="region" aria-label="ข้อมูลรุ่นปัจจุบัน">
            <CohortBadge cohort={cohort} currentAcademicYear={settings.currentAcademicYear} />
          </div>
        </div>
      </FadeIn>

      {actionable.length > 0 && (
        <FadeIn delay={0.1}>
          <Card variant="elevated">
            <CardHeader>
              <CardTitle>ยอดค้าง</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-col gap-1">
                <MoneyAmount satang={totalOwedSatang} className="text-display text-foreground" />
                <p className="text-body-sm text-subtle-foreground">
                  จาก {actionable.length} รายการ{overdueCount > 0 ? ` · เกินกำหนด ${overdueCount}` : ""}
                </p>
              </div>

              <BalanceSummary balanceSatang={balanceSatang} belowOwedTotal />

              <section className="flex flex-col gap-3" aria-labelledby="actionable-payments-heading">
                <div className="flex flex-col gap-1">
                  <h2 id="actionable-payments-heading" className="font-heading text-h4 text-foreground">รายการที่ต้องจ่าย</h2>
                </div>
                <StaggerList className="gap-2">
                  {actionable.map((row) => (
                    <StaggerItem key={row.id}>
                      <PaymentRow row={row} />
                    </StaggerItem>
                  ))}
                </StaggerList>
              </section>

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

      {actionable.length === 0 && (
        <FadeIn delay={0.1}>
          <Card>
            <CardHeader>
              <CardTitle>เครดิตและยอดค้าง</CardTitle>
            </CardHeader>
            <CardContent>
              <BalanceSummary balanceSatang={balanceSatang} />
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
                title="ยังไม่มีรายการเก็บเงิน"
                className="py-6"
              />
            </CardContent>
          </Card>
        </FadeIn>
      )}

      <FadeIn delay={0.2}>
        <Link href="/balance" className="block rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring">
          <Card className="border-primary/20 bg-secondary/30 transition-colors hover:border-primary hover:shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-start gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-soft-foreground">
                  <LandmarkIcon className="size-5" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <CardTitle>{formatMemberFundLabel()}</CardTitle>
                </div>
              </div>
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
          <CardContent className="flex flex-col gap-2">
            {balanceHistory.length === 0 ? (
              <EmptyState
                icon={WalletIcon}
                title="ยอดยังไม่เคยเปลี่ยน"
                description="เมื่อมีการจ่ายเกิน จ่ายขาด หรือแอดมินปรับยอด รายการจะแสดงที่นี่"
                className="py-6"
              />
            ) : (
              <>
                {renderBalanceHistory(balanceHistory.slice(0, 3))}
                {balanceHistory.length > 3 && (
                  <details className="group flex flex-col gap-2">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 px-4 py-2 text-body-sm font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring">
                      <span>ดูทั้งหมด</span>
                      <span className="text-caption text-subtle-foreground">{balanceHistory.length} รายการ</span>
                    </summary>
                    {renderBalanceHistory(balanceHistory.slice(3))}
                  </details>
                )}
              </>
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
                className="py-6"
              />
            ) : (
              <div className="flex flex-col gap-2">
                <StaggerList className="gap-2">
                  {paidHistory.slice(0, 3).map((row) => (
                    <StaggerItem key={row.id}>
                      <PaymentRow row={row} />
                    </StaggerItem>
                  ))}
                </StaggerList>
                {paidHistory.length > 3 && (
                  <details className="group flex flex-col gap-2">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md border border-border bg-secondary/40 px-4 py-2 text-body-sm font-medium text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring">
                      <span>ดูทั้งหมด</span>
                      <span className="text-caption text-subtle-foreground">{paidHistory.length} รายการ</span>
                    </summary>
                    <StaggerList className="gap-2">
                      {paidHistory.slice(3).map((row) => (
                        <StaggerItem key={row.id}>
                          <PaymentRow row={row} />
                        </StaggerItem>
                      ))}
                    </StaggerList>
                  </details>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </FadeIn>

      {cancelledRows.length > 0 && (
        <FadeIn delay={0.3}>
          <details data-cancelled-collections className="group overflow-hidden rounded-lg border border-border bg-card">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-ring">
              <span className="text-body-sm font-medium text-foreground">รายการที่ยกเลิกแล้ว</span>
              <span className="flex items-center gap-2 text-caption text-subtle-foreground">
                {cancelledRows.length} รายการ
                <ChevronRightIcon className="size-4 transition-transform group-open:rotate-90" aria-hidden />
              </span>
            </summary>
            <div className="flex flex-col gap-3 border-t border-border px-4 py-4">
              <p className="text-body-sm text-subtle-foreground">รายการเหล่านี้ไม่รวมในยอดค้างหรือจำนวนรายการเกินกำหนด</p>
              <StaggerList className="gap-2">
                {cancelledRows.map((row) => (
                  <StaggerItem key={row.id}><PaymentRow row={row} /></StaggerItem>
                ))}
              </StaggerList>
            </div>
          </details>
        </FadeIn>
      )}

    </main>
  );
}

function BalanceSummary({
  balanceSatang,
  belowOwedTotal = false,
}: {
  balanceSatang: number;
  /** Rendered under the "ยอดค้าง" total, so say plainly that it is not part of it. */
  belowOwedTotal?: boolean;
}) {
  const isDebt = balanceSatang < 0;
  const hasCredit = balanceSatang > 0;
  const label = isDebt ? "ยอดค้างยกมา" : hasCredit ? "เครดิตคงเหลือ" : "ยอดคงเหลือ";
  const explanation = isDebt
    ? belowOwedTotal
      ? "ยังไม่รวมในยอดค้างข้างบน จะบวกเข้ารายการถัดไป"
      : "จะบวกเข้ารายการถัดไป"
    : hasCredit
      ? belowOwedTotal
        ? "ยังไม่หักจากยอดค้างข้างบน ใช้เครดิตได้ตอนจ่ายแต่ละรายการ"
        : "ใช้เครดิตได้ตอนจ่ายแต่ละรายการ"
      : "ตอนนี้ไม่มีเครดิตหรือยอดค้างคงเหลือ";

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border bg-secondary/40 px-4 py-3">
      <p className="text-caption font-medium text-subtle-foreground">ยอดเงินส่วนตัวของคุณ</p>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-body-sm font-medium text-foreground">{label}</p>
        <MoneyAmount
          satang={Math.abs(balanceSatang)}
          className={cn("text-body-sm font-medium", isDebt ? "text-destructive" : hasCredit ? "text-success-foreground" : "text-foreground")}
        />
      </div>
      <p className="text-caption text-subtle-foreground">{explanation}</p>
    </div>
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
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-md border border-border bg-card px-4 py-3 transition-colors outline-none hover:border-primary hover:shadow-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-col items-start gap-1 text-left">
          <span className="line-clamp-2 w-full min-w-0 whitespace-normal break-words text-body-sm font-medium text-foreground">{row.title}</span>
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
            <span className="inline-flex items-center gap-1 text-caption font-medium text-accent">
              {row.collectionStatus === "cancelled"
                ? "ดูรายการ"
                : row.status === "unpaid"
                  ? "จ่ายเงิน"
                  : row.status === "rejected"
                    ? "ส่งสลิปใหม่"
                    : "ดูสถานะ"}
              <ChevronRightIcon className="size-3.5" aria-hidden />
            </span>
          </span>
        </span>
      </Link>
    </Pressable>
  );
}
