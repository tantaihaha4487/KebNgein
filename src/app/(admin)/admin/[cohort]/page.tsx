import type { Types } from "mongoose";
import { requireCohortAdminPage } from "@/lib/auth/page-session";
import Link from "next/link";
import {
  BanknoteIcon,
  ChevronRightIcon,
  ClipboardCheckIcon,
  MailWarningIcon,
  PlayCircleIcon,
  ScaleIcon,
  TriangleAlertIcon,
  UploadIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { MoneyAmount } from "@/components/ui/money-amount";
import { buttonVariants } from "@/components/ui/button";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { Pressable } from "@/components/motion/pressable";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel, PaymentModel, UserModel } from "@/lib/db/models";
import { cn } from "@/lib/utils";
import { findBalanceDrift } from "@/lib/balance/detect-balance-drift";
import { getAdminDashboardSummary } from "@/lib/billing/dashboard-summary";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { getCohortSettings } from "@/lib/cohorts";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";
import { CollectionRateDonut } from "@/components/charts/collection-rate-donut";
import { CollectionProgressBars } from "@/components/charts/collection-progress-bars";
import { getActiveCollectionProgress } from "@/lib/reports/finance-charts";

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

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <ArchivedCohortBanner status={cohort.status} />
      <FadeIn>
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-h2 text-foreground">แดชบอร์ดแอดมิน</h1>
          <p className="text-body-sm text-subtle-foreground">
            {needsAttention.length > 0
              ? `มีรายการค้างใน ${needsAttention.length} ประเภทงาน`
              : "ไม่มีรายการค้างที่ต้องดำเนินการ"}
          </p>
        </div>
      </FadeIn>

      {!cohortSettings.promptPayId && (
        <Alert className="border-warning/40 bg-warning/[0.08]">
          <TriangleAlertIcon className="text-warning-foreground" aria-hidden />
          <div className="flex flex-col gap-1">
            <AlertTitle>ยังไม่ได้ตั้งค่า PromptPay</AlertTitle>
            <AlertDescription>
              สมาชิกจะยังไม่เห็น QR รับเงินในหน้าชำระรายการ — <Link href={`${cohortPath}/settings#promptPayId`}>ตั้งค่า PromptPay</Link>
            </AlertDescription>
          </div>
        </Alert>
      )}

      <FadeIn delay={0.05}>
        <Card>
          <CardHeader>
            <CardTitle>ภาพรวมการเงิน</CardTitle>
            <CardDescription>รวมเฉพาะรายการชำระเงินในรายการเก็บเงินที่กำลังเปิดอยู่</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-body-sm text-subtle-foreground">ยอดที่คาดว่าจะได้รับ</p>
              <MoneyAmount satang={dashboardSummary.totalExpectedSatang} className="text-h3 text-foreground" />
            </div>
            <div>
              <p className="text-body-sm text-subtle-foreground">ยอดที่ได้รับแล้ว</p>
              <MoneyAmount satang={dashboardSummary.totalPaidSatang} className="text-h3 text-success-foreground" />
            </div>
            <div>
              <p className="text-body-sm text-subtle-foreground">ยอดคงค้างสุทธิ</p>
              <MoneyAmount satang={dashboardSummary.totalOutstandingSatang} className="text-h3 text-warning-foreground" />
            </div>
            <div>
              <p className="text-body-sm text-subtle-foreground">รายการเกินกำหนด</p>
              <p className={cn("font-money text-h3", dashboardSummary.overdueCount > 0 ? "text-destructive-hover" : "text-foreground")}>
                {dashboardSummary.overdueCount.toLocaleString("th-TH")} รายการ
              </p>
            </div>
          </CardContent>
        </Card>
      </FadeIn>

      <FadeIn delay={0.1}>
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <CollectionRateDonut
            counts={dashboardSummary.statusCounts}
            paidSatang={dashboardSummary.totalPaidSatang}
            expectedSatang={dashboardSummary.totalExpectedSatang}
          />
          <CollectionProgressBars rows={collectionProgress} basePath={`${cohortPath}/collections`} />
        </section>
      </FadeIn>

      <FadeIn delay={0.15}>
        <StaggerList className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tiles.map((tile) => {
            const Icon = tile.icon;
            const isWaiting = tile.count > 0 && tile.tone !== "neutral";
            return (
              <StaggerItem key={tile.label}>
                <Pressable className="h-full">
                  <Link
                    href={tile.href}
                    className="group grid h-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card p-4 transition-colors outline-none hover:border-primary hover:shadow-md focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 sm:grid-cols-2 sm:items-start sm:gap-x-4 sm:gap-y-4 sm:p-6"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "col-start-1 row-start-1 flex size-10 shrink-0 items-center justify-center rounded-md",
                        isWaiting && tile.tone === "urgent"
                          ? "bg-destructive/[0.10] text-destructive-hover"
                          : isWaiting
                            ? "bg-warning/[0.15] text-warning-foreground"
                            : "bg-secondary text-subtle-foreground"
                      )}
                    >
                      <Icon className="size-5" />
                    </span>
                    <span
                      className={cn(
                        "col-start-3 row-start-1 justify-self-end font-money text-h2 leading-none sm:col-start-2 sm:row-start-1 sm:text-h1",
                        isWaiting && tile.tone === "urgent"
                          ? "text-destructive-hover"
                          : isWaiting
                            ? "text-warning-foreground"
                            : "text-foreground"
                      )}
                    >
                      {tile.count}
                    </span>
                    <div className="col-start-2 row-start-1 flex min-w-0 flex-col gap-1 sm:col-span-2 sm:col-start-1 sm:row-start-2">
                      <span className="font-heading text-h4 text-foreground">{tile.label}</span>
                      <span className="text-body-sm text-subtle-foreground">{tile.description}</span>
                      <span className="mt-1 inline-flex items-center gap-1 text-body-sm font-medium text-accent">
                        เปิดดู
                        <ChevronRightIcon
                          className="size-4 transition-transform group-hover:translate-x-0.5"
                          aria-hidden
                        />
                      </span>
                    </div>
                  </Link>
                </Pressable>
              </StaggerItem>
            );
          })}
        </StaggerList>
      </FadeIn>

      <FadeIn delay={0.2}>
        <Card>
          <CardHeader>
            <CardTitle>ทางลัด</CardTitle>
            <CardDescription>งานที่ทำบ่อย</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {cohort.status === "active" && (
              <Link href={`${cohortPath}/collections/new`} className={cn(buttonVariants())}>
                สร้างรายการเก็บเงิน
              </Link>
            )}
            <Link href={`${cohortPath}/students`} className={cn(buttonVariants({ variant: "outline" }))}>
              ดูรายชื่อนักศึกษา
            </Link>
            <Link href={`${cohortPath}/settings`} className={cn(buttonVariants({ variant: "outline" }))}>
              ตั้งค่ารุ่น
            </Link>
            {cohort.status === "active" && (
              <Link href={`${cohortPath}/collections`} className={cn(buttonVariants({ variant: "outline" }))}>
                <PlayCircleIcon aria-hidden />
                รันรอบที่ถึงกำหนด
              </Link>
            )}
            {admin.isSuperAdmin && (
              <Link href="/admin/system/students" className={cn(buttonVariants({ variant: "outline" }))}>
                <UploadIcon aria-hidden />
                จัดการนักศึกษาทั้งหมด
              </Link>
            )}
          </CardContent>
        </Card>
      </FadeIn>
    </main>
  );
}

/** Slips waiting in a cancelled collection are frozen, so they don't count as work to review. */
async function cancelledCollectionIds(groupId: string): Promise<Types.ObjectId[]> {
  return CollectionModel.distinct("_id", { groupId, status: "cancelled" }) as Promise<Types.ObjectId[]>;
}
