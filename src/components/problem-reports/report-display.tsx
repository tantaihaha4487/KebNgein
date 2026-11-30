import type { ReactNode } from "react";
import Link from "next/link";
import { Archive, Check, CircleCheck, Clock3, Inbox, ListFilter, MessageSquare, Paperclip, ShieldCheck, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format-date";
import { reportReference, type ReportCategory, type ReportFilter, type ReportStatus } from "@/lib/problem-reports/contract";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { problemReportScreenshotMessages as screenshotMessages } from "@/i18n/messages/th/common/problem-report-screenshots";
import { reportScreenshotPath } from "@/lib/problem-reports/screenshot-contract";

const statusAppearance = {
  new: { variant: "warning", icon: Inbox },
  acknowledged: { variant: "primary-soft", icon: ShieldCheck },
  in_progress: { variant: "info", icon: Clock3 },
  resolved: { variant: "success", icon: CircleCheck },
} as const;

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  const { variant, icon: Icon } = statusAppearance[status];
  return <Badge variant={variant}><Icon aria-hidden="true" className="size-3 shrink-0" />{messages.statuses[status]}</Badge>;
}

export function ReportStatusFilterLink({ status, href, selected }: { status: ReportFilter; href: string; selected: boolean }) {
  const appearance = status === "all" || status === "open" ? null : statusAppearance[status];
  const Icon = appearance ? appearance.icon : status === "all" ? ListFilter : Archive;
  const label = status === "all" ? messages.all : status === "open" ? messages.allOpen : messages.statuses[status];
  return (
    <Link
      href={href}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "group flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg border bg-card px-2 py-1.5 text-body-sm outline-none focus-visible:ring-3 focus-visible:ring-ring sm:px-3",
        selected ? "border-primary font-semibold ring-1 ring-primary" : "border-border hover:border-primary",
      )}
    >
      <Badge variant={appearance?.variant ?? "secondary"} className="h-auto min-w-0 shrink px-2 whitespace-normal sm:px-3">
        <Icon aria-hidden="true" className="size-3 shrink-0" />
        {label}
      </Badge>
      {selected ? <Check aria-hidden="true" className="ml-auto size-4 shrink-0 text-primary" /> : null}
    </Link>
  );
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
  replyForm, viewerRole,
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
  viewerRole: "member" | "admin";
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
            <section className="grid min-w-0 gap-3 rounded-lg border border-border bg-secondary/30 p-3 sm:p-4">
              <h3 className="flex items-center gap-2 font-semibold"><Paperclip aria-hidden="true" className="size-4 shrink-0 text-primary" />{screenshotMessages.attachment}</h3>
              {/* Fetch directly with the current session, not through an image optimizer. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={reportScreenshotPath(id)} alt={screenshotMessages.attachment} loading="lazy" className="max-h-80 max-w-full justify-self-start rounded-md border border-border object-contain" />
              <a href={reportScreenshotPath(id)} target="_blank" rel="noreferrer" className={reportLink}>{screenshotMessages.open}</a>
            </section>
          )}
          {payment || unavailablePayment ? (
            <div>
              <p className="text-subtle-foreground">{messages.payment}</p>
              {payment ? <Link href={payment.href} className={reportLink}>{payment.title}</Link> : <p>{messages.paymentUnavailable}</p>}
            </div>
          ) : null}
        </CardContent>
      </Card>
      <Card role="region" aria-labelledby="report-conversation-title">
        <CardHeader><CardTitle id="report-conversation-title" className="flex items-center gap-2"><MessageSquare aria-hidden="true" className="size-4 shrink-0 text-primary" />{messages.replies}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 text-body-sm">
          {chronologicalReplies.length ? (
            <ol className="grid min-w-0 gap-3">
              {chronologicalReplies.map((reply, index) => {
                const isMember = reply.authorRole === "member";
                const isOwnSide = (isMember ? "member" : "admin") === viewerRole;
                const RoleIcon = isMember ? UserRound : ShieldCheck;
                return (
                  <li key={index} className={cn(
                    "grid w-fit min-w-0 max-w-[90%] gap-2 rounded-xl border border-border px-3 py-2.5 sm:max-w-[75%] sm:px-4 sm:py-3",
                    isOwnSide
                      ? "justify-self-end rounded-br-sm bg-primary-soft/65"
                      : "justify-self-start rounded-bl-sm bg-secondary/45",
                  )}>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <Badge variant={isMember ? "secondary" : "primary-soft"} className="max-w-full shrink whitespace-normal font-semibold">
                        <RoleIcon aria-hidden="true" className="shrink-0" />
                        {isMember ? messages.memberReplyAuthor : messages.adminName}
                      </Badge>
                      <time className="wrap-anywhere text-caption text-subtle-foreground" dateTime={reply.createdAt.toISOString()}>{formatDateTime(reply.createdAt)}</time>
                    </div>
                    <p className="wrap-anywhere whitespace-pre-wrap">{reply.text}</p>
                  </li>
                );
              })}
            </ol>
          ) : <p className="rounded-lg border border-dashed border-border bg-secondary/30 p-4 text-subtle-foreground">{messages.noReply}</p>}
          {replyForm}
        </CardContent>
      </Card>
    </>
  );
}
