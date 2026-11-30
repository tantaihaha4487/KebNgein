import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format-date";
import { reportReference, type ReportCategory, type ReportStatus } from "@/lib/problem-reports/contract";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { problemReportScreenshotMessages as screenshotMessages } from "@/i18n/messages/th/common/problem-report-screenshots";
import { reportScreenshotPath } from "@/lib/problem-reports/screenshot-contract";

const statusVariants = {
  new: "warning", acknowledged: "info", in_progress: "primary-soft", resolved: "success",
} as const;

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  return <Badge variant={statusVariants[status]}>{messages.statuses[status]}</Badge>;
}

type Row = { id: string; category: ReportCategory; status: ReportStatus; createdAt: Date; cohort?: string; latestReply?: string };
export function ReportList({ rows, base, member = false }: { rows: Row[]; base: string; member?: boolean }) {
  if (!rows.length) return <p className="rounded-md border border-border bg-card p-5 text-body-sm text-subtle-foreground">{messages.empty}</p>;
  return (
    <ul className="grid gap-3">
      {rows.map((row) => (
        <li key={row.id}>
          <Link
            href={`${base}/${row.id}`}
            className="flex min-h-11 flex-col gap-2 rounded-lg border border-border bg-card p-4 text-body-sm outline-none hover:border-primary focus-visible:ring-3 focus-visible:ring-ring sm:px-5"
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{messages.categories[row.category]}</span>
              <ReportStatusBadge status={row.status} />
            </span>
            <span className="flex flex-wrap gap-x-3 gap-y-1 text-subtle-foreground">
              <span className="break-all font-mono">{reportReference(row.id)}</span>
              <span>{formatDateTime(row.createdAt)}</span>
              {row.cohort && <span>{messages.cohort} {row.cohort}</span>}
            </span>
            {member && <span className="line-clamp-2 wrap-anywhere text-subtle-foreground">{row.latestReply || messages.noReply}</span>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export const reportLink = "inline-flex min-h-11 w-fit items-center rounded-md px-1 text-body-sm font-medium text-primary underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring";

export function ReportPagination({ page, hasNext, hrefForPage }: { page: number; hasNext: boolean; hrefForPage: (page: number) => string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {page > 1 && <Link href={hrefForPage(page - 1)} className={buttonVariants({ variant: "outline" })}>{messages.pageBack}</Link>}
      {hasNext && page < 9999 && <Link href={hrefForPage(page + 1)} className={buttonVariants({ variant: "outline" })}>{messages.pageNext}</Link>}
    </div>
  );
}

export function ReportDetail({
  hasScreenshot,
  id, status, details, createdAt, replies, payment, unavailablePayment, reporter, cohort,
  replyForm,
}: {
  hasScreenshot?: boolean;
  id: string;
  status: ReportStatus;
  details: string;
  createdAt: Date;
  replies: { text: string; createdAt: Date; authorRole?: "member" | "admin" | null }[];
  payment: { href: string; title: string } | null;
  unavailablePayment?: boolean;
  reporter?: string | null;
  cohort?: string;
  replyForm?: ReactNode;
}) {
  const chronologicalReplies = [...replies].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return (
    <>
      <Card>
        <CardHeader><CardTitle>{messages.details}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 text-body-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className="text-subtle-foreground">{messages.reference}</dt><dd className="break-all font-mono">{reportReference(id)}</dd></div>
            <div><dt className="text-subtle-foreground">{messages.recent}</dt><dd>{formatDateTime(createdAt)}</dd></div>
            <div><dt className="text-subtle-foreground">{messages.status}</dt><dd><ReportStatusBadge status={status} /></dd></div>
            {reporter && <div><dt className="text-subtle-foreground">{messages.reporter}</dt><dd className="wrap-anywhere">{reporter}</dd></div>}
            {cohort && <div><dt className="text-subtle-foreground">{messages.cohort}</dt><dd>{cohort}</dd></div>}
          </dl>
          <p className="wrap-anywhere whitespace-pre-wrap rounded-md bg-secondary/40 p-3">{details}</p>
          {hasScreenshot && (
            <div className="grid gap-2">
              {/* Fetch directly with the current session, not through an image optimizer. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={reportScreenshotPath(id)} alt={screenshotMessages.attachment} loading="lazy" className="max-h-80 max-w-full justify-self-start rounded-md border border-border object-contain" />
              <a href={reportScreenshotPath(id)} target="_blank" rel="noreferrer" className={reportLink}>{screenshotMessages.open}</a>
            </div>
          )}
          {payment || unavailablePayment ? (
            <div>
              <p className="text-subtle-foreground">{messages.payment}</p>
              {payment ? <Link href={payment.href} className={reportLink}>{payment.title}</Link> : <p>{messages.paymentUnavailable}</p>}
            </div>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{messages.replies}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 text-body-sm">
          {chronologicalReplies.length ? (
            <ol className="grid gap-3">
              {chronologicalReplies.map((reply, index) => (
                <li key={index} className="grid gap-1 rounded-md border border-border p-3">
                  <span className="font-medium">{reply.authorRole === "member" ? messages.memberReplyAuthor : messages.adminName}</span>
                  <time className="text-caption text-subtle-foreground" dateTime={reply.createdAt.toISOString()}>{formatDateTime(reply.createdAt)}</time>
                  <p className="wrap-anywhere whitespace-pre-wrap">{reply.text}</p>
                </li>
              ))}
            </ol>
          ) : <p className="text-subtle-foreground">{messages.noReply}</p>}
          {replyForm}
        </CardContent>
      </Card>
    </>
  );
}
