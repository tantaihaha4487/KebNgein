import Link from "next/link";
import { ExternalLinkIcon, FileTextIcon, MailIcon, ShieldCheckIcon } from "lucide-react";
import { commonPrivacyMessages as messages } from "@/i18n/messages/th/common/privacy";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { SupportContactAction } from "@/components/onboarding/support-contact-action";
import { memberReportsPath } from "@/lib/problem-reports/contract";
import type { ResolvedPrivacyContact } from "@/lib/settings/support-contact";

const REFERENCE_DOCUMENTS = [
  {
    title: messages.doc1Title,
    description: messages.doc1Desc,
    localHref: "/privacy-docs/pdpa-act-2562.pdf",
    localLabel: messages.doc1LocalLabel,
    sourceHref: "https://www.pdpc.or.th/category/pdpc-law/enactment/",
    sourceLabel: messages.doc1SourceLabel,
  },
  {
    title: messages.doc2Title,
    description: messages.doc2Desc,
    localHref: "/privacy-docs/ubu-pdpa-notice-2569.pdf",
    localLabel: messages.doc2LocalLabel,
    sourceHref: "https://www.ubu.ac.th/web/ubuprivacy",
    sourceLabel: messages.doc2SourceLabel,
  },
  {
    title: messages.doc3Title,
    description: messages.doc3Desc,
    localHref: "/privacy-docs/ubu-student-privacy-notice.pdf",
    localLabel: messages.doc3LocalLabel,
    sourceHref: "https://www.ubu.ac.th/web/ubuprivacy",
    sourceLabel: messages.doc3SourceLabel,
  },
] as const;

export function PdpaNoticeContent({
  contact,
  canUseSupportMenu = false,
}: {
  contact: ResolvedPrivacyContact;
  canUseSupportMenu?: boolean;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">
          <ShieldCheckIcon aria-hidden />
          {messages.versionBadge}
        </Badge>
      </div>

      <Alert role="status" className="border-info/30 bg-info/[0.06]">
        <AlertTitle>{messages.introDisclaimerTitle}</AlertTitle>
        <AlertDescription>{messages.introDisclaimerBody}</AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec1Title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-body-sm text-muted-foreground">
          <p>{messages.sec1Body}</p>
          <div className="flex flex-col gap-2">
            <p className="font-medium text-foreground">{messages.sec1ContactLabel}</p>
            <SupportContactAction contact={contact.primaryContact} />
            {contact.showSeparateCentralEmail && (
              <div className="flex flex-wrap items-center gap-2 text-body-sm">
                <span className="font-medium text-foreground">{messages.sec1CentralEmailLabel}</span>
                <a
                  href={contact.centralEmailContact.href}
                  className="inline-flex items-center gap-1.5 font-medium text-primary underline underline-offset-4 hover:text-primary/80"
                >
                  <MailIcon className="size-4" aria-hidden />
                  {contact.centralEmailContact.text}
                </a>
              </div>
            )}
            <p className="text-caption text-subtle-foreground">{messages.sec1ContactHandlerNote}</p>
          </div>
          {canUseSupportMenu && (
            <div>
              <Link href={memberReportsPath} className={buttonVariants({ variant: "outline", size: "sm" })}>
                {messages.sec1SupportMenuButton}
              </Link>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec2Title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-body-sm text-muted-foreground">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>{messages.sec2Item1}</li>
            <li>{messages.sec2Item2}</li>
            <li>{messages.sec2Item3}</li>
            <li>{messages.sec2Item4}</li>
          </ul>
          <p className="rounded-md bg-secondary/50 px-3 py-2 text-foreground">{messages.sec2SensitiveNote}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec3Title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-body-sm text-muted-foreground">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>{messages.sec3Item1}</li>
            <li>{messages.sec3Item2}</li>
            <li>{messages.sec3Item3}</li>
          </ul>
          <p className="font-medium text-foreground">{messages.sec3Consequence}</p>
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <h3 className="font-medium text-foreground">{messages.sec3ActivityTitle}</h3>
            <p>{messages.sec3ActivityBody}</p>
            <p>{messages.sec3ActivityLimit}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec4Title}</CardTitle>
        </CardHeader>
        <CardContent className="text-body-sm text-muted-foreground">
          <p>{messages.sec4Body}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec5Title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-body-sm text-muted-foreground">
          <p>{messages.sec5Intro}</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>{messages.sec5Item1}</li>
            <li>{messages.sec5Item2}</li>
            <li>{messages.sec5Item3}</li>
            <li>{messages.sec5Item4}</li>
          </ul>
          <p className="text-caption text-subtle-foreground">{messages.sec5TransferNote}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec6Title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-body-sm text-muted-foreground">
          <p>{messages.sec6Intro}</p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>{messages.sec6Item1}</li>
            <li>{messages.sec6Item2}</li>
            <li>{messages.sec6Item3}</li>
            <li>{messages.sec6Item4}</li>
          </ul>
          <p className="rounded-md border border-border bg-secondary/30 px-3 py-2.5 text-foreground">
            {messages.sec6HowToExercise}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec7Title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-body-sm text-muted-foreground">
          <p>{messages.sec7Security}</p>
          <p className="font-medium text-foreground">{messages.sec7Complaint}</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{messages.sec8Title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-body-sm text-muted-foreground">
          <p>{messages.sec8Intro}</p>
          <ul className="flex flex-col gap-3">
            {REFERENCE_DOCUMENTS.map((doc) => (
              <li
                key={doc.localHref}
                className="flex flex-col justify-between gap-3 rounded-md border border-border bg-card p-3.5 sm:flex-row sm:items-center"
              >
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium text-foreground">{doc.title}</span>
                  <span className="text-caption text-subtle-foreground">{doc.description}</span>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a
                    href={doc.localHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    <FileTextIcon className="size-4" aria-hidden />
                    {doc.localLabel}
                  </a>
                  <a
                    href={doc.sourceHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    <ExternalLinkIcon className="size-4" aria-hidden />
                    {doc.sourceLabel}
                  </a>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-caption text-subtle-foreground">{messages.ubuDpoNote}</p>
        </CardContent>
      </Card>
    </div>
  );
}
