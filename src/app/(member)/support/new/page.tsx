import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { NewReportForm } from "@/components/problem-reports/report-forms";
import { reportLink } from "@/components/problem-reports/report-display";
import { requireActiveMemberPage } from "@/lib/auth/page-session";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { memberReportsPath } from "@/lib/problem-reports/contract";
import { listOwnReportPayments } from "@/lib/problem-reports/service";

export default async function NewReportPage({ searchParams }: { searchParams: Promise<{ paymentId?: string | string[] }> }) {
  const user = await requireActiveMemberPage();
  if (!user.studentRecordId || !user.groupId) notFound();

  const { paymentId } = await searchParams;
  const payments = await listOwnReportPayments(user);
  const selectedPaymentId = payments.find((payment) => payment.id === paymentId)?.id;

  return (
    <main id="main-content" className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8">
      <Link className={reportLink} href={memberReportsPath}>{messages.backToList}</Link>
      <Card>
        <CardHeader><CardTitle as="h1" className="text-h2">{messages.newReport}</CardTitle></CardHeader>
        <CardContent className="grid gap-4">
          {paymentId && !selectedPaymentId && <p role="status" className="text-body-sm text-subtle-foreground">{messages.noPaymentAvailable}</p>}
          <NewReportForm payments={payments} selectedPaymentId={selectedPaymentId} />
        </CardContent>
      </Card>
    </main>
  );
}
