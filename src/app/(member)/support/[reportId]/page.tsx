import Link from "next/link";
import { notFound } from "next/navigation";
import { ReportDetail, reportLink } from "@/components/problem-reports/report-display";
import { MemberReplyForm } from "@/components/problem-reports/member-reply-form";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { memberReportsPath, REPORT_REPLY_LIMIT } from "@/lib/problem-reports/contract";
import { getMemberReport, getReportPayment } from "@/lib/problem-reports/service";

export default async function MyReportDetailPage({ params }: { params: Promise<{ reportId: string }> }) {
  const user = await requireActiveMemberPage();
  const { reportId } = await params;
  const report = await getMemberReport(user, reportId);
  if (!report) notFound();
  const payment = await getReportPayment(report, user);

  return (
    <main id="main-content" className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8">
      <Link className={reportLink} href={memberReportsPath}>{messages.backToList}</Link>
      <h1 className="font-heading text-h2">{messages.report}: {messages.categories[report.category]}</h1>
      <ReportDetail
          viewerRole="member"
        id={reportId}
        status={report.status}
        details={report.details}
        createdAt={report.createdAt}
        replies={report.replies}
        replyForm={<MemberReplyForm id={reportId} status={report.status} replyLimitReached={report.replies.length >= REPORT_REPLY_LIMIT} />}
        payment={payment ? { title: payment.title, href: `/payments/${payment.id}` } : null}
        unavailablePayment={Boolean(report.paymentId && !payment)}
        hasScreenshot={report.hasScreenshot}
      />
    </main>
  );
}
