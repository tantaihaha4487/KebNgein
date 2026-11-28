import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { ReportList, ReportPagination } from "@/components/problem-reports/report-display";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { memberReportsPath, reportPage } from "@/lib/problem-reports/contract";
import { listMemberReports } from "@/lib/problem-reports/service";

export default async function MyReportsPage({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  const user = await requireActiveMemberPage();
  const page = reportPage((await searchParams).page);
  const { rows, hasNext } = await listMemberReports(user, page);

  return (
    <main id="main-content" className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-heading text-h2">{messages.memberMenu}</h1>
          <p className="text-body-sm text-subtle-foreground">{messages.memberIntro}</p>
        </div>
        <Link href={`${memberReportsPath}/new`} className={buttonVariants()}>{messages.newReport}</Link>
      </header>
      <ReportList rows={rows.map((row) => ({ ...row, id: String(row._id) }))} base={memberReportsPath} member />
      <ReportPagination page={page} hasNext={hasNext} hrefForPage={(target) => `${memberReportsPath}?page=${target}`} />
    </main>
  );
}
