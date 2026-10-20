import type { Types } from "mongoose";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import {
  BanknoteIcon,
  ClipboardCheckIcon,
  MailWarningIcon,
  ScaleIcon,
  UploadIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { MoneyAmount } from "@/components/ui/money-amount";
import { buttonVariants } from "@/components/ui/button";
import { FadeIn } from "@/components/motion/fade-in";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel, PaymentModel, UserModel } from "@/lib/db/models";
import { cn } from "@/lib/utils";
import { findBalanceDrift } from "@/lib/balance/detect-balance-drift";
import { getAdminDashboardSummary } from "@/lib/billing/dashboard-summary";
import { getCohortSettings } from "@/lib/cohorts";
import { CollectionRateDonut } from "@/components/charts/collection-rate-donut";
import { CollectionProgressBars } from "@/components/charts/collection-progress-bars";
import { getActiveCollectionProgress } from "@/lib/reports/finance-charts";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { StatStrip } from "@/components/admin-ui/stat-strip";
import { WorkQueue } from "@/components/admin-ui/work-queue";
import { formatCohortLabel } from "@/lib/cohorts/label";
import { getSettings } from "@/lib/settings/get-settings";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { TriangleAlertIcon } from "lucide-react";

export default async function AdminDashboardPage({
  params,
}: {
  params: Promise<{ cohort: string }>;
}) {
  const { cohort: cohortCode } = await params;
  const { user: admin, groupId, cohort } = await requireCohortAdminPage(cohortCode);
  const cohortPath = `/admin/${cohort.cohortCode}`;
  await dbConnect();

  const [
    pendingSlips,
    activeMembers,
    activeCollections,
    failedJobs,
    balanceDrift,
    dashboardSummary,
    cohortSettings,
    collectionProgress,
    appSettings,
  ] =
    await Promise.all([
      PaymentModel.countDocuments({ groupId, status: "pending_review", collectionId: { $nin: await cancelledCollectionIds(groupId) } }),
      UserModel.countDocuments({ groupId, status: "active" }),
      CollectionModel.countDocuments({ groupId, status: "active" }),
      NotificationJobModel.countDocuments({ groupId, status: "failed" }),
      findBalanceDrift(groupId),
      getAdminDashboardSummary(groupId),
      getCohortSettings(groupId),
      getActiveCollectionProgress(groupId),
      getSettings(),
    ]);

  // Ordered by how much each demands of the admin, not alphabetically. A tile with a
  // non-zero count is work waiting, and says so in colour — so the page can be triaged at
  // a glance instead of read. Counts that are merely informational stay neutral, which is
  // what keeps the coloured ones meaningful.
  const tiles: {
    href: string;
    label: string;
    description: string;
    count: number;
    icon: LucideIcon;
    tone: "urgent" | "attention" | "neutral";
  }[] = [
    {
      href: `${cohortPath}/payments?status=pending_review`,
      label: "สลิปรอตรวจสอบ",
      description: "สลิปที่สมาชิกส่งเข้ามาและยังไม่ได้ตรวจ",
      count: pendingSlips,
      icon: ClipboardCheckIcon,
      tone: "attention",
    },
    {
      href: `${cohortPath}/notifications?status=failed`,
      label: "แจ้งเตือนล้มเหลว",
      description: "อีเมลที่ส่งไม่สำเร็จและควรลองส่งใหม่",
      count: failedJobs,
      icon: MailWarningIcon,
      tone: "urgent",
    },
    {
      href: `${cohortPath}/members`,
      label: "ยอดคงเหลือไม่ตรงกัน",
      description: "ยอดแคชที่ต้องตรวจสอบและคำนวณใหม่จากประวัติ",
      count: balanceDrift.length,
      icon: ScaleIcon,
      tone: "urgent",
    },
    {
      href: `${cohortPath}/collections`,
      label: "รายการเก็บเงินที่เปิดอยู่",
      description: "รายการที่ยังอยู่ระหว่างเก็บเงิน และรอบเก็บเงินประจำ",
      count: activeCollections,
      icon: BanknoteIcon,
      tone: "neutral",
    },
    {
      href: `${cohortPath}/members`,
      label: "สมาชิกที่ใช้งานอยู่",
      description: "ให้/ถอดสิทธิ์แอดมินของสมาชิก",
      count: activeMembers,
      icon: UsersIcon,
      tone: "neutral",
    },
  ];

  const needsAttention = tiles.filter((t) => t.tone !== "neutral" && t.count > 0);
  const scope = {
    kind: "cohort" as const,
    cohortCode: cohort.cohortCode,
    label: formatCohortLabel(cohort, appSettings.currentAcademicYear),
    status: cohort.status,
  };

  return (
    <AdminPage>
      <AdminPageHeader
        scope={scope}
        crumbs={admin.isSuperAdmin ? [{ href: "/admin", label: "ทุกรุ่น" }] : undefined}
        title="แดชบอร์ดแอดมิน"
        description={needsAttention.length > 0
          ? `มีรายการค้างใน ${needsAttention.length} ประเภทงาน`
          : "ไม่มีรายการค้างที่ต้องดำเนินการ"}
        actions={(
          <>
            {cohort.status === "active" && (
              <Link href={`${cohortPath}/collections/new`} className={cn(buttonVariants())}>
                สร้างรายการเก็บเงิน
              </Link>
            )}
            {cohort.status === "active" && (
              <Link href={`${cohortPath}/collections#billing-cycles`} className={cn(buttonVariants({ variant: "outline" }))}>
                รอบเก็บเงินประจำ
              </Link>
            )}
          </>
        )}
      />

      {!cohortSettings.promptPayId && (
        <Alert className="border-warning/40 bg-warning/[0.08]">
          <TriangleAlertIcon className="text-warning-foreground" aria-hidden />
          <div className="flex min-w-0 flex-col gap-1">
            <AlertTitle className="text-warning-foreground">ยังไม่ได้ตั้งค่า PromptPay</AlertTitle>
            <AlertDescription>
              สมาชิกจะยังไม่เห็น QR รับเงินในหน้าชำระรายการ —{" "}
              <Link className="font-medium text-accent underline-offset-4 hover:underline" href={`${cohortPath}/settings#promptPayId`}>ตั้งค่า PromptPay</Link>
            </AlertDescription>
          </div>
        </Alert>
      )}

      <FadeIn>
        <section className="grid gap-6 @4xl/page:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] @4xl/page:items-start">
          <StatStrip
            elevated
            label={`ภาพรวมการเงิน รุ่น ${cohort.cohortCode}`}
            columns={2}
            caption={`เฉพาะรุ่น ${cohort.cohortCode} · รวมเฉพาะรายการที่กำลังเปิด`}
            items={[
              { label: "ยอดที่คาดว่าจะได้รับ", value: <MoneyAmount satang={dashboardSummary.totalExpectedSatang} className="text-h2" /> },
              { label: "ยอดที่ได้รับแล้ว", value: <MoneyAmount satang={dashboardSummary.totalPaidSatang} className="text-h2" />, tone: "positive" },
              { label: "ยอดคงค้างสุทธิ", value: <MoneyAmount satang={dashboardSummary.totalOutstandingSatang} className="text-h2" />, tone: "attention" },
              { label: "รายการเกินกำหนด", value: <span className="inline-flex items-baseline"><span className="font-money text-h2">{dashboardSummary.overdueCount.toLocaleString("th-TH")}</span>{" "}<span className="text-body-sm text-subtle-foreground">รายการ</span></span>, tone: dashboardSummary.overdueCount > 0 ? "urgent" : "neutral" },
            ]}
          />
          <div className="flex min-w-0 flex-col gap-3">
            <WorkQueue
              title="งานที่ต้องทำ"
              persistItems
              items={tiles.filter((tile) => tile.tone !== "neutral").map((tile) => ({
                href: tile.href,
                icon: tile.icon,
                label: tile.label,
                description: tile.description,
                count: tile.count,
                tone: tile.tone,
              }))}
              emptyTitle="ไม่มีงานค้าง"
              emptyDescription="ไม่มีงานที่ต้องดำเนินการในรุ่นนี้"
            />
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-body-sm">
              {tiles.filter((tile) => tile.tone === "neutral").map((tile) => (
                <Link
                  key={tile.label}
                  href={tile.href}
                  aria-label={`${tile.label} ${tile.count.toLocaleString("th-TH")} รายการ`}
                  className="min-h-11 inline-flex items-center gap-1 text-accent underline-offset-4 hover:underline"
                >
                  <span>{tile.label}</span>
                  <span aria-hidden="true" className="font-money tabular-nums">{tile.count.toLocaleString("th-TH")}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>
      </FadeIn>

      <FadeIn delay={0.05}>
        <section className="grid gap-6 @4xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <CollectionRateDonut
            counts={dashboardSummary.statusCounts}
            paidSatang={dashboardSummary.totalPaidSatang}
            expectedSatang={dashboardSummary.totalExpectedSatang}
          />
          <CollectionProgressBars rows={collectionProgress} basePath={`${cohortPath}/collections`} />
        </section>
      </FadeIn>

      <div className="flex flex-col gap-2">
        <h2 className="font-heading text-h4 text-foreground">ทางลัด</h2>
        <div className="flex flex-wrap gap-2">
          <Link href={`${cohortPath}/students`} className={cn(buttonVariants({ variant: "outline" }))}>ดูรายชื่อนักศึกษา</Link>
          <Link href={`${cohortPath}/settings`} className={cn(buttonVariants({ variant: "outline" }))}>ตั้งค่ารุ่น</Link>
          {admin.isSuperAdmin && (
            <Link href="/admin/system/students" className={cn(buttonVariants({ variant: "outline" }))}>
              <UploadIcon aria-hidden />จัดการนักศึกษาทั้งหมด
            </Link>
          )}
        </div>
      </div>
    </AdminPage>
  );
}

/** Slips waiting in a cancelled collection are frozen, so they don't count as work to review. */
async function cancelledCollectionIds(groupId: string): Promise<Types.ObjectId[]> {
  return CollectionModel.distinct("_id", { groupId, status: "cancelled" }) as Promise<Types.ObjectId[]>;
}
