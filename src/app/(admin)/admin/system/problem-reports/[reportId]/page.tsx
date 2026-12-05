import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminPage } from "@/components/admin-ui/admin-page";
import { AdminPageHeader } from "@/components/admin-ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { ReportDetail, reportLink } from "@/components/problem-reports/report-display";
import { ModerateReportForm } from "@/components/problem-reports/report-forms";
import { requireSuperAdminPage } from "@/lib/auth/page-session";
import { CohortGroupModel, UserModel } from "@/lib/db/models";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { adminReportsPath, REPORT_REPLY_LIMIT } from "@/lib/problem-reports/contract";
import { getReportPayment, getSystemReport } from "@/lib/problem-reports/service";

export default async function SystemReportDetailPage({ params }: { params: Promise<{ reportId: string }> }) {
  await requireSuperAdminPage();
  const { reportId } = await params;
  const report = await getSystemReport(reportId);
  if (!report) notFound();
  const [payment, cohort, reporter] = await Promise.all([
    getReportPayment(report),
    CohortGroupModel.findById(report.groupId, { cohortCode: 1 }).lean(),
    UserModel.findById(report.userId, { name: 1, email: 1 }).lean(),
  ]);

  return (
    <AdminPage>
      <AdminPageHeader scope={{ kind: "system" }} title={messages.categories[report.category]}
        actions={<Link className={reportLink} href={adminReportsPath}>{messages.backToList}</Link>}
      />
      <ReportDetail viewerRole="admin" id={reportId} status={report.status} details={report.details} createdAt={report.createdAt}
        replies={report.replies}
        payment={payment && cohort ? { title: payment.title, href: `/admin/${cohort.cohortCode}/payments/${payment.id}` } : null}
        unavailablePayment={Boolean(report.paymentId && (!payment || !cohort))}
        reporter={reporter?.name ?? reporter?.email}
        cohort={cohort?.cohortCode}
        hasScreenshot={report.hasScreenshot}
      />
      <Card>
        <CardContent className="pt-6"><ModerateReportForm id={reportId} status={report.status} revision={report.revision} replyLimitReached={report.replies.length >= REPORT_REPLY_LIMIT} /></CardContent>
      </Card>
    </AdminPage>
  );
}
