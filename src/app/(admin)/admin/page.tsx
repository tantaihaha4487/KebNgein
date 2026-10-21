import type { Types } from "mongoose";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowRightIcon, CheckCircle2Icon, ChevronDownIcon, ChevronRightIcon, ClipboardCheckIcon, Layers3Icon, UserCheckIcon } from "lucide-react";
import type { Session } from "next-auth";
import { FadeIn } from "@/components/motion/fade-in";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { WorkQueue } from "@/components/admin-ui/work-queue";
import { DataPanel } from "@/components/admin-ui/data-panel";
import { RowCard, RowCardList } from "@/components/admin-ui/responsive-rows";
import { EmptyState } from "@/components/ui/empty-state";
import { MoneyAmount } from "@/components/ui/money-amount";
import { CohortStateBadge } from "@/components/system/cohort-state-badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
  const [cohorts, settings, pendingUsers] = await Promise.all([
    listCohorts({ includeArchived: true }),
    getSettings(),
    UserModel.countDocuments({ status: "pending" }),
  ]);
  const overview: CohortOverview[] = await Promise.all(cohorts.map(async (cohort) => {
    const groupId = String(cohort._id);
    const [members, activeCollections, pendingReviews, dashboard, treasury] = await Promise.all([
      UserModel.countDocuments({ groupId, status: "active", studentRecordId: { $ne: null } }),
      CollectionModel.countDocuments({ groupId, status: "active" }),
      PaymentModel.countDocuments({ groupId, status: "pending_review", collectionId: { $nin: await cancelledCollectionIds(groupId) } }),
      getAdminDashboardSummary(groupId),
      getTreasurySummary(groupId),
    ]);
    return {
      cohort,
      members,
      activeCollections,
      pendingReviews,
      outstandingSatang: dashboard.totalOutstandingSatang,
      centralBalanceSatang: treasury.centralBalanceSatang,
    };
  }));
  // Keep the existing order: cohorts with the most review work first, then cohort code.
  const active = overview
    .filter((row) => row.cohort.status === "active")
    .sort((a, b) => b.pendingReviews - a.pendingReviews || a.cohort.cohortCode.localeCompare(b.cohort.cohortCode));
  const archived = overview
    .filter((row) => row.cohort.status === "archived")
    .sort((a, b) => a.cohort.cohortCode.localeCompare(b.cohort.cohortCode));
  const queueItems = [
    {
      href: "/admin/system/pending",
      icon: UserCheckIcon,
      label: "คำขอผู้ใช้รอตรวจสอบ",
      count: pendingUsers,
      tone: "attention" as const,
    },
    ...active
      .filter((row) => row.pendingReviews > 0)
      .map((row) => ({
        href: `/admin/${row.cohort.cohortCode}/payments?status=pending_review`,
        icon: ClipboardCheckIcon,
        label: "สลิปรอตรวจ",
        description: formatCohortLabel(row.cohort, settings.currentAcademicYear),
        count: row.pendingReviews,
        tone: "attention" as const,
        scope: {
          kind: "cohort" as const,
          cohortCode: row.cohort.cohortCode,
          label: formatCohortLabel(row.cohort, settings.currentAcademicYear),
          status: row.cohort.status,
        },
      })),
  ];

  return (
    <AdminPage>
      <AdminPageHeader
        scope={{ kind: "system" }}
        title="ภาพรวมทุกรุ่น"
        description={`ปีการศึกษา พ.ศ. ${settings.currentAcademicYear} · เปิดใช้งาน ${active.length.toLocaleString("th-TH")} รุ่น`}
        actions={
          <>
            <Link href="/admin/system/batches/new" className={cn(buttonVariants())}>สร้างรายการข้ามรุ่น</Link>
            <div className="grid grid-cols-2 gap-2 @2xl/page:flex">
              <Link href="/admin/system/cohorts" className={cn(buttonVariants({ variant: "outline" }))}>จัดการรุ่น</Link>
              <Link href="/admin/system/academic-year" className={cn(buttonVariants({ variant: "outline" }))}>เลื่อนปีการศึกษา</Link>
            </div>
          </>
        }
      />

      <FadeIn>
        {queueItems.some((item) => item.count > 0) ? (
          <WorkQueue
            title="งานที่รอดำเนินการ"
            items={queueItems}
            emptyTitle="ไม่มีงานค้างในทุกรุ่น"
            emptyDescription="คำขอและสลิปรอตรวจได้รับการดูแลครบแล้ว"
          />
        ) : (
          // Nothing to act on: one quiet line, so the ledger stays the focus of the page.
          <p role="status" className="flex min-h-12 items-center gap-3 rounded-md border border-success/20 bg-success/[0.06] px-4 py-3 text-body-sm sm:px-6">
            <CheckCircle2Icon aria-hidden className="size-5 shrink-0 text-success-foreground" />
            <span className="font-medium text-success-foreground">ไม่มีงานค้างในทุกรุ่น</span>
            <span className="hidden text-subtle-foreground sm:inline">คำขอและสลิปรอตรวจได้รับการดูแลครบแล้ว</span>
          </p>
        )}
      </FadeIn>

      <FadeIn delay={0.05}>
        <DataPanel
          id="active-cohort-ledger"
          title="รุ่นที่เปิดใช้งาน"
          count={active.length}
          footer="ยอดเงินแสดงแยกตามรุ่น และไม่รวมข้ามรุ่น"
          elevated
        >
          {active.length === 0 ? (
            <EmptyState
              icon={Layers3Icon}
              title="ยังไม่มีรุ่นที่เปิดใช้งาน"
              description="สร้างรุ่นก่อน แล้วจึงเริ่มเพิ่มนักศึกษาและรายการเก็บเงิน"
              action={<Link href="/admin/system/cohorts" className={cn(buttonVariants())}>จัดการรุ่น <ArrowRightIcon aria-hidden /></Link>}
            />
          ) : (
            <CohortLedger rows={active} academicYear={settings.currentAcademicYear} />
          )}
        </DataPanel>
      </FadeIn>

      <FadeIn delay={0.1}>
        <details className="group overflow-hidden rounded-md border border-border bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/25 sm:px-6">
            <span className="font-heading text-h4 text-foreground">รุ่นที่เก็บถาวร ({archived.length.toLocaleString("th-TH")})</span>
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-subtle-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-border">
            {archived.length === 0 ? (
              <EmptyState icon={Layers3Icon} title="ยังไม่มีรุ่นที่เก็บถาวร" />
            ) : (
              <CohortLedger rows={archived} academicYear={settings.currentAcademicYear} showState />
            )}
          </div>
        </details>
      </FadeIn>
    </AdminPage>
  );
}

function CohortLedger({ rows, academicYear, showState = false }: { rows: CohortOverview[]; academicYear: number; showState?: boolean }) {
  return (
    <>
      <div className="hidden @4xl/page:block">
        <Table aria-label="ภาพรวมแยกตามรุ่น">
          <TableHeader>
            <TableRow>
              <TableHead>รุ่น</TableHead>
              <TableHead className="text-right">สมาชิก</TableHead>
              <TableHead className="text-right">รายการที่เปิด</TableHead>
              <TableHead className="text-right">สลิปรอตรวจ</TableHead>
              <TableHead className="text-right">ยอดค้างสุทธิ</TableHead>
              <TableHead className="text-right">ยอดกองกลาง</TableHead>
              <TableHead><span className="sr-only">เปิดรุ่น</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <LedgerRow key={String(row.cohort._id)} row={row} academicYear={academicYear} showState={showState} />
            ))}
          </TableBody>
        </Table>
      </div>
      <RowCardList className="@4xl/page:hidden">
        {rows.map((row) => (
          <LedgerRowCard key={String(row.cohort._id)} row={row} academicYear={academicYear} showState={showState} />
        ))}
      </RowCardList>
    </>
  );
}

function LedgerRow({ row, academicYear, showState }: { row: CohortOverview; academicYear: number; showState: boolean }) {
  const label = formatCohortLabel(row.cohort, academicYear);
  return (
    <TableRow className="relative">
      <TableCell className="min-w-56">
        <Link href={`/admin/${row.cohort.cohortCode}`} className="group/link inline-flex min-h-11 items-center gap-3 rounded-sm after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25">
          <CohortMonogram code={row.cohort.cohortCode} status={row.cohort.status} size="md" />
          <span className="min-w-0">
            <span className="block truncate font-medium text-foreground">{label}</span>
            {showState && <span className="mt-0.5 block"><CohortStateBadge status={row.cohort.status} /></span>}
          </span>
        </Link>
      </TableCell>
      <TableCell className="text-right font-money tabular-nums">{row.members.toLocaleString("th-TH")}</TableCell>
      <TableCell className="text-right font-money tabular-nums">{row.activeCollections.toLocaleString("th-TH")}</TableCell>
      <TableCell className={cn("text-right font-money tabular-nums", row.pendingReviews > 0 && "font-medium text-warning-foreground")}>
        {row.pendingReviews.toLocaleString("th-TH")}
      </TableCell>
      <TableCell className="text-right"><MoneyAmount satang={row.outstandingSatang} className="ml-auto text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></TableCell>
      <TableCell className="text-right"><MoneyAmount satang={row.centralBalanceSatang} className="ml-auto text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></TableCell>
      <TableCell className="w-10"><ChevronRightIcon aria-hidden className="size-4 text-subtle-foreground" /></TableCell>
    </TableRow>
  );
}

function LedgerRowCard({ row, academicYear, showState }: { row: CohortOverview; academicYear: number; showState: boolean }) {
  const label = formatCohortLabel(row.cohort, academicYear);
  return (
    <RowCard
      href={`/admin/${row.cohort.cohortCode}`}
      title={<span className="flex min-w-0 items-center gap-3"><CohortMonogram code={row.cohort.cohortCode} status={row.cohort.status} size="md" /><span className="truncate">{label}</span></span>}
      status={showState ? <CohortStateBadge status={row.cohort.status} /> : undefined}
      className="transition-colors hover:bg-muted/50"
    >
      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <LedgerMetric label="สมาชิก" value={row.members.toLocaleString("th-TH")} />
        <LedgerMetric label="รายการที่เปิด" value={row.activeCollections.toLocaleString("th-TH")} />
        <LedgerMetric label="สลิปรอตรวจ" value={row.pendingReviews.toLocaleString("th-TH")} attention={row.pendingReviews > 0} />
        <div><p className="text-caption text-subtle-foreground">ยอดค้างสุทธิ</p><MoneyAmount satang={row.outstandingSatang} className="text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></div>
        <div className="col-span-2 border-t border-border pt-3"><p className="text-caption text-subtle-foreground">ยอดกองกลาง</p><MoneyAmount satang={row.centralBalanceSatang} className="text-body-sm" numberClassName="text-body-sm font-medium" currencyClassName="text-body-sm" /></div>
      </div>
    </RowCard>
  );
}

function LedgerMetric({ label, value, attention = false }: { label: string; value: string; attention?: boolean }) {
  return <div><p className="text-caption text-subtle-foreground">{label}</p><p className={cn("font-money text-body-sm tabular-nums", attention && "font-medium text-warning-foreground")}>{value}</p></div>;
}

/** Slips waiting in a cancelled collection are frozen, so they don't count as work to review. */
async function cancelledCollectionIds(groupId: string): Promise<Types.ObjectId[]> {
  return CollectionModel.distinct("_id", { groupId, status: "cancelled" }) as Promise<Types.ObjectId[]>;
}
