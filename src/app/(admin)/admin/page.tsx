import type { Types } from "mongoose";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRightIcon, Layers3Icon } from "lucide-react";
import type { Session } from "next-auth";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { buttonVariants } from "@/components/ui/button";
import { requireActiveMemberPage, requireSuperAdminPage } from "@/lib/auth/page-session";
import { AuthorizationError, requireAnyAdmin } from "@/lib/auth/session";
import { formatCohortLabel, getCohortById, listCohorts } from "@/lib/cohorts";
import { getAdminDashboardSummary } from "@/lib/billing/dashboard-summary";
import { getTreasurySummary } from "@/lib/treasury/summary";
import { CollectionModel, PaymentModel, UserModel } from "@/lib/db/models";
import { dbConnect } from "@/lib/db/connect";
import { getSettings } from "@/lib/settings/get-settings";
import { cn } from "@/lib/utils";
import { CohortStateBadge } from "@/components/system/cohort-state-badge";

type CohortOverview = {
  cohort: Awaited<ReturnType<typeof listCohorts>>[number];
  members: number;
  activeCollections: number;
  pendingReviews: number;
  outstandingSatang: number;
  centralBalanceSatang: number;
};

export default async function AdminOverviewPage() {
  await requireActiveMemberPage();
  let admin: Session["user"];
  try {
    admin = await requireAnyAdmin();
  } catch (error) {
    if (error instanceof AuthorizationError) redirect("/dashboard");
    throw error;
  }

  // Group admins continue to land directly on their own cohort dashboard.
  if (!admin.isSuperAdmin) {
    if (!admin.groupId) notFound();
    const cohort = await getCohortById(admin.groupId);
    if (!cohort) notFound();
    redirect(`/admin/${cohort.cohortCode}`);
  }

  await requireSuperAdminPage();
  await dbConnect();
  const [cohorts, settings] = await Promise.all([listCohorts({ includeArchived: true }), getSettings()]);
  const overview: CohortOverview[] = await Promise.all(cohorts.map(async (cohort) => {
    const groupId = String(cohort._id);
    const [members, activeCollections, pendingReviews, dashboard, treasury] = await Promise.all([
      UserModel.countDocuments({ groupId, status: "active", studentRecordId: { $ne: null } }),
      CollectionModel.countDocuments({ groupId, status: "active" }),
      PaymentModel.countDocuments({ groupId, status: "pending_review", collectionId: { $nin: await cancelledCollectionIds(groupId) } }),
      getAdminDashboardSummary(groupId),
      getTreasurySummary(groupId),
    ]);
    return { cohort, members, activeCollections, pendingReviews, outstandingSatang: dashboard.totalOutstandingSatang, centralBalanceSatang: treasury.centralBalanceSatang };
  }));
  const active = overview.filter((row) => row.cohort.status === "active").sort((a, b) => b.pendingReviews - a.pendingReviews || a.cohort.cohortCode.localeCompare(b.cohort.cohortCode));
  const archived = overview.filter((row) => row.cohort.status === "archived").sort((a, b) => a.cohort.cohortCode.localeCompare(b.cohort.cohortCode));

  return <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-1"><h1 className="font-heading text-h2 text-foreground">ภาพรวมทุกรุ่น</h1><p className="text-body-sm text-subtle-foreground">งานที่รอตรวจจะแสดงก่อน เพื่อให้เริ่มจากรุ่นที่ต้องการการดูแลมากที่สุด</p></div>
      <div className="flex flex-wrap gap-2"><Link href="/admin/system/batches/new" className={cn(buttonVariants())}>สร้างรายการข้ามรุ่น</Link><Link href="/admin/system/academic-year" className={cn(buttonVariants({ variant: "outline" }))}>เลื่อนปีการศึกษา</Link><Link href="/admin/system/cohorts" className={cn(buttonVariants({ variant: "outline" }))}>สร้างรุ่น</Link></div>
    </header>

    {active.length === 0 ? <EmptyState icon={Layers3Icon} title="ยังไม่มีรุ่นที่เปิดใช้งาน" description="สร้างรุ่นก่อน แล้วจึงเริ่มเพิ่มนักศึกษาและรายการเก็บเงิน" action={<Link href="/admin/system/cohorts" className={cn(buttonVariants())}>จัดการรุ่น <ArrowRightIcon aria-hidden /></Link>} /> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{active.map((row) => <CohortCard key={String(row.cohort._id)} row={row} academicYear={settings.currentAcademicYear} />)}</div>}

    <details className="rounded-lg border border-border bg-card p-4">
      <summary className="min-h-11 cursor-pointer py-2 font-heading text-h4">รุ่นที่เก็บถาวร ({archived.length})</summary>
      <div className="pt-4">{archived.length === 0 ? <EmptyState icon={Layers3Icon} title="ยังไม่มีรุ่นที่เก็บถาวร" /> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{archived.map((row) => <CohortCard key={String(row.cohort._id)} row={row} academicYear={settings.currentAcademicYear} />)}</div>}</div>
    </details>
  </main>;
}

function CohortCard({ row, academicYear }: { row: CohortOverview; academicYear: number }) {
  const label = formatCohortLabel(row.cohort, academicYear);
  return <Link href={`/admin/${row.cohort.cohortCode}`} className="group rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/25">
    <Card className="h-full transition-colors group-hover:border-primary">
      <CardHeader className="gap-3"><div className="flex flex-wrap items-start justify-between gap-2"><CardTitle>{label}</CardTitle><CohortStateBadge status={row.cohort.status} /></div><CardDescription>ดูภาพรวมและเปิดแดชบอร์ดของรุ่นนี้</CardDescription></CardHeader>
      <CardContent className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Metric label="สมาชิก" value={row.members.toLocaleString("th-TH")} />
        <Metric label="รายการที่เปิด" value={row.activeCollections.toLocaleString("th-TH")} />
        <Metric label="สลิปรอตรวจ" value={row.pendingReviews.toLocaleString("th-TH")} attention={row.pendingReviews > 0} />
        <div><p className="text-caption text-subtle-foreground">ยอดค้างสุทธิ</p><MoneyAmount satang={row.outstandingSatang} className="text-body-sm font-medium" /></div>
        <div className="col-span-2 border-t border-border pt-3"><p className="text-caption text-subtle-foreground">ยอดกองกลาง</p><MoneyAmount satang={row.centralBalanceSatang} className="text-h3 text-foreground" /></div>
      </CardContent>
    </Card>
  </Link>;
}

function Metric({ label, value, attention = false }: { label: string; value: string; attention?: boolean }) {
  return <div><p className="text-caption text-subtle-foreground">{label}</p><p className={cn("text-h4", attention && "text-warning-foreground")}>{value}</p></div>;
}

/** Slips waiting in a cancelled collection are frozen, so they don't count as work to review. */
async function cancelledCollectionIds(groupId: string): Promise<Types.ObjectId[]> {
  return CollectionModel.distinct("_id", { groupId, status: "cancelled" }) as Promise<Types.ObjectId[]>;
}
