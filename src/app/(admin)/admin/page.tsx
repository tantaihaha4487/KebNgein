import Link from "next/link";
import {
  BanknoteIcon,
  ChevronRightIcon,
  ClipboardCheckIcon,
  MailWarningIcon,
  PlayCircleIcon,
  ScaleIcon,
  UploadIcon,
  UserCheckIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { FadeIn } from "@/components/motion/fade-in";
import { StaggerItem, StaggerList } from "@/components/motion/stagger";
import { Pressable } from "@/components/motion/pressable";
import { dbConnect } from "@/lib/db/connect";
import { CollectionModel, NotificationJobModel, PaymentModel, UserModel } from "@/lib/db/models";
import { cn } from "@/lib/utils";
import { findBalanceDrift } from "@/lib/balance/detect-balance-drift";
import { getAdminDashboardSummary } from "@/lib/billing/dashboard-summary";
import { formatBahtWithUnit } from "@/lib/validation/amount";

export default async function AdminDashboardPage() {
  await dbConnect();

  const [
    pendingUsers,
    pendingSlips,
    activeMembers,
    activeCollections,
    failedJobs,
    balanceDrift,
    dashboardSummary,
  ] =
    await Promise.all([
      UserModel.countDocuments({ status: "pending" }),
      PaymentModel.countDocuments({ status: "pending_review" }),
      UserModel.countDocuments({ status: "active" }),
      CollectionModel.countDocuments({ status: "active" }),
      NotificationJobModel.countDocuments({ status: "failed" }),
      findBalanceDrift(),
      getAdminDashboardSummary(),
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
      href: "/admin/members?tab=pending",
      label: "ผู้ใช้รอตรวจสอบ",
      description: "บัญชีที่รอการอนุมัติเชื่อมรหัสนักศึกษา",
      count: pendingUsers,
      icon: UserCheckIcon,
      tone: "attention",
    },
    {
      href: "/admin/payments?status=pending_review",
      label: "สลิปรอตรวจสอบ",
      description: "สลิปที่สมาชิกส่งเข้ามาและยังไม่ได้ตรวจ",
      count: pendingSlips,
      icon: ClipboardCheckIcon,
      tone: "attention",
    },
    {
      href: "/admin/notifications?status=failed",
      label: "แจ้งเตือนล้มเหลว",
      description: "อีเมลที่ส่งไม่สำเร็จและควรลองส่งใหม่",
      count: failedJobs,
      icon: MailWarningIcon,
      tone: "urgent",
    },
    {
      href: "/admin/members?tab=members",
      label: "ยอดคงเหลือไม่ตรงกัน",
      description: "ยอดแคชที่ต้องตรวจสอบและคำนวณใหม่จากประวัติ",
      count: balanceDrift.length,
      icon: ScaleIcon,
      tone: "urgent",
    },
    {
      href: "/admin/collections",
      label: "รายการเก็บเงินที่เปิดอยู่",
      description: "รายการที่ยังอยู่ระหว่างเก็บเงิน และรอบเก็บเงินประจำ",
      count: activeCollections,
      icon: BanknoteIcon,
      tone: "neutral",
    },
    {
      href: "/admin/members?tab=members",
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
      <FadeIn>
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-h2 text-foreground">แดชบอร์ดแอดมิน</h1>
          <p className="text-body-sm text-subtle-foreground">
            {needsAttention.length > 0
              ? `มี ${needsAttention.length} เรื่องที่ต้องดำเนินการ`
              : "ไม่มีรายการค้างที่ต้องดำเนินการ"}
          </p>
        </div>
      </FadeIn>

      <FadeIn delay={0.05}>
        <Card>
          <CardHeader>
            <CardTitle>ภาพรวมการเงิน</CardTitle>
            <CardDescription>รวมเฉพาะรายการชำระเงินในรายการเก็บเงินที่กำลังเปิดอยู่</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-body-sm text-subtle-foreground">ยอดที่คาดว่าจะได้รับ</p>
              <p className="font-money text-h3 text-foreground">
                {formatBahtWithUnit(dashboardSummary.totalExpectedSatang)}
              </p>
            </div>
            <div>
              <p className="text-body-sm text-subtle-foreground">ยอดที่ได้รับแล้ว</p>
              <p className="font-money text-h3 text-success-foreground">
                {formatBahtWithUnit(dashboardSummary.totalPaidSatang)}
              </p>
            </div>
            <div>
              <p className="text-body-sm text-subtle-foreground">ยอดคงค้างสุทธิ</p>
              <p className="font-money text-h3 text-warning-foreground">
                {formatBahtWithUnit(dashboardSummary.totalOutstandingSatang)}
              </p>
            </div>
            <div>
              <p className="text-body-sm text-subtle-foreground">รายการเกินกำหนด</p>
              <p className="font-money text-h3 text-destructive-hover">
                {dashboardSummary.overdueCount.toLocaleString("th-TH")} รายการ
              </p>
            </div>
          </CardContent>
        </Card>
      </FadeIn>

      <StaggerList className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((tile) => {
          const Icon = tile.icon;
          const isWaiting = tile.count > 0 && tile.tone !== "neutral";
          return (
            <StaggerItem key={tile.label}>
              <Pressable className="h-full">
                <Link
                  href={tile.href}
                  className="group flex h-full flex-col justify-between gap-4 rounded-md border border-border bg-card p-6 transition-colors outline-none hover:border-primary hover:shadow-md focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-md",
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
                        "font-money text-h1 leading-none",
                        isWaiting && tile.tone === "urgent"
                          ? "text-destructive-hover"
                          : isWaiting
                            ? "text-warning-foreground"
                            : "text-foreground"
                      )}
                    >
                      {tile.count}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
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

      <FadeIn delay={0.2}>
        <Card>
          <CardHeader>
            <CardTitle>ทางลัด</CardTitle>
            <CardDescription>งานที่ทำบ่อย</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/admin/collections/new" className={cn(buttonVariants())}>
              สร้างรายการเก็บเงิน
            </Link>
            <Link href="/admin/students" className={cn(buttonVariants({ variant: "outline" }))}>
              จัดการรายชื่อนักศึกษา
            </Link>
            <Link href="/admin/settings" className={cn(buttonVariants({ variant: "outline" }))}>
              ตั้งค่าระบบ
            </Link>
            <Link href="/admin/collections" className={cn(buttonVariants({ variant: "outline" }))}>
              <PlayCircleIcon aria-hidden />
              รันรอบที่ถึงกำหนด
            </Link>
            <Link href="/admin/students?import=1" className={cn(buttonVariants({ variant: "outline" }))}>
              <UploadIcon aria-hidden />
              นำเข้ารายชื่อนักศึกษา
            </Link>
          </CardContent>
        </Card>
      </FadeIn>
    </main>
  );
}
