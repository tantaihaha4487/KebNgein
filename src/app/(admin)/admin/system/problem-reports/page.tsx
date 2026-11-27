import Link from "next/link";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { ReportList, ReportPagination } from "@/components/problem-reports/report-display";
import { buttonVariants } from "@/components/ui/button";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { CohortGroupModel } from "@/lib/db/models";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { adminReportsPath, REPORT_FILTERS, reportPage, type ReportFilter } from "@/lib/problem-reports/contract";
import { reportFilterSchema } from "@/lib/problem-reports/input";
import { listSystemReports } from "@/lib/problem-reports/service";

function reportListHref(filter: ReportFilter, page = 1) {
  return `${adminReportsPath}?status=${filter}${page > 1 ? `&page=${page}` : ""}`;
}

export default async function SystemReportsPage({ searchParams }: { searchParams: Promise<{ status?: string | string[]; page?: string | string[] }> }) {
  await requireSuperAdminPage();
  const query = await searchParams;
  const filter = reportFilterSchema.safeParse(query.status).data ?? "all";
  const page = reportPage(query.page);
  const { rows, hasNext } = await listSystemReports(filter, page);
  const cohorts = await CohortGroupModel.find({ _id: { $in: rows.map((row) => row.groupId) } }, { cohortCode: 1 }).lean();
  const cohortCodes = new Map(cohorts.map((cohort) => [String(cohort._id), cohort.cohortCode]));

  return (
    <AdminPage>
      <AdminPageHeader scope={{ kind: "system" }} title={messages.adminTitle} description={messages.adminIntro} />
      <nav aria-label={messages.filter} className="flex flex-wrap gap-2">
        {REPORT_FILTERS.map((status) => (
          <Link key={status} href={reportListHref(status)} aria-current={status === filter ? "page" : undefined}
            className={buttonVariants({ variant: status === filter ? "default" : "outline", size: "sm", className: "min-h-11" })}
          >
            {status === "all" ? messages.all : status === "open" ? messages.allOpen : messages.statuses[status]}
          </Link>
        ))}
      </nav>
      <ReportList rows={rows.map((row) => ({ ...row, id: String(row._id), cohort: cohortCodes.get(String(row.groupId)) }))} base={adminReportsPath} />
      <ReportPagination page={page} hasNext={hasNext} hrefForPage={(target) => reportListHref(filter, target)} />
    </AdminPage>
  );
}
