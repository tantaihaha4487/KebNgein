import Link from "next/link";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { ReportList, ReportPagination } from "@/components/problem-reports/report-display";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { problemReportFilterMessages as filterMessages } from "@/i18n/messages/th/common/problem-report-filters";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { adminReportsPath, REPORT_FILTERS } from "@/lib/problem-reports/contract";
import {
  parseSystemReportQuery, REPORT_REFERENCE_SEARCH_MAX_LENGTH, systemReportQueueHref, type SystemReportSearchParams,
} from "@/lib/problem-reports/system-filters";
import { listSystemReports } from "@/lib/problem-reports/service";

const fieldGroup = "flex min-w-0 flex-col gap-1.5 text-body-sm font-medium";

export default async function SystemReportsPage({ searchParams }: { searchParams: Promise<SystemReportSearchParams> }) {
  await requireSuperAdminPage();
  const { filters, page } = parseSystemReportQuery(await searchParams);
  const { rows, hasNext, cohorts } = await listSystemReports(filters, page);
  const cohortCodes = new Map(cohorts.map((cohort) => [String(cohort._id), cohort.cohortCode]));
  const hasFilters = filters.status !== "all" || Boolean(filters.cohort || filters.reference);

  return (
    <AdminPage>
      <AdminPageHeader scope={{ kind: "system" }} title={messages.adminTitle} description={messages.adminIntro} />
      <div className="grid gap-4">
        <nav aria-label={messages.filter} className="flex flex-wrap gap-2">
          {REPORT_FILTERS.map((status) => (
            <Link
              key={status}
              href={systemReportQueueHref({ ...filters, status })}
              aria-current={status === filters.status ? "page" : undefined}
              className={buttonVariants({ variant: status === filters.status ? "default" : "outline", size: "sm", className: "min-h-11" })}
            >
              {status === "all" ? messages.all : status === "open" ? messages.allOpen : messages.statuses[status]}
            </Link>
          ))}
        </nav>
        <form
          key={systemReportQueueHref(filters, page)}
          action={adminReportsPath}
          method="get"
          className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 lg:flex-row lg:items-end"
        >
          <input type="hidden" name="status" value={filters.status} />
          <div className={fieldGroup}>
            <label htmlFor="report-filter-cohort">{filterMessages.cohort}</label>
            <select
              id="report-filter-cohort"
              name="cohort"
              defaultValue={filters.cohort}
              className="min-h-11 rounded-md border border-input bg-background px-3 text-body-sm font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              <option value="">{filterMessages.allCohorts}</option>
              {filters.cohort && !cohorts.some((cohort) => cohort.cohortCode === filters.cohort) && (
                <option value={filters.cohort}>{filterMessages.unknownCohort}</option>
              )}
              {cohorts.map((cohort) => (
                <option value={cohort.cohortCode} key={cohort.cohortCode}>
                  {cohort.cohortCode}{cohort.nickname ? ` · ${cohort.nickname}` : ""}
                </option>
              ))}
            </select>
          </div>
          <div className={`${fieldGroup} lg:flex-1`}>
            <label htmlFor="report-filter-reference">{filterMessages.reference}</label>
            <Input
              id="report-filter-reference"
              name="reference"
              type="search"
              placeholder="KN-…"
              defaultValue={filters.reference}
              maxLength={REPORT_REFERENCE_SEARCH_MAX_LENGTH}
              autoComplete="off"
              spellCheck={false}
              className="font-mono font-normal"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{filterMessages.apply}</Button>
            {hasFilters && <Link href={adminReportsPath} className={buttonVariants({ variant: "outline" })}>{filterMessages.reset}</Link>}
          </div>
        </form>
      </div>
      {hasFilters && !rows.length ? (
        <p className="rounded-md border border-border bg-card p-5 text-body-sm text-subtle-foreground">{filterMessages.noResults}</p>
      ) : (
        <ReportList rows={rows.map((row) => ({ ...row, id: String(row._id), cohort: cohortCodes.get(String(row.groupId)) }))} base={adminReportsPath} />
      )}
      <ReportPagination page={page} hasNext={hasNext} hrefForPage={(target) => systemReportQueueHref(filters, target)} />
    </AdminPage>
  );
}
