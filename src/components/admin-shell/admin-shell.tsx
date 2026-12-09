import { adminShellAdminShellMessages as messages } from "@/i18n/messages/th/admin/admin-shell";
import { productMessages } from "@/i18n/messages/th/common/product";
import { commonPrivacyMessages } from "@/i18n/messages/th/common/privacy";

import Link from "next/link";
import type { Session } from "next-auth";
import { LogOutIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
import { CohortSwitcher, type CohortSwitcherOption } from "@/components/nav/cohort-switcher";
import { PageTransition } from "@/components/motion/page-transition";
import { AdminNavBar } from "@/components/admin-shell/admin-nav-bar";
import { cohortNameWithoutCode } from "@/lib/cohorts/label";

export function AdminShell({
  children,
  user,
  isSuperAdmin,
  groupAdminCohortCode,
  groupCohort,
  cohorts,
  pendingUsers,
  signOutAction,
}: {
  children: React.ReactNode;
  user: Session["user"];
  isSuperAdmin: boolean;
  groupAdminCohortCode: string | null;
  groupCohort: CohortSwitcherOption | null;
  cohorts: CohortSwitcherOption[];
  pendingUsers: number;
  signOutAction: () => Promise<void>;
}) {
  const displayName = user.name ?? user.email ?? messages.displayName;

  return (
    <div data-admin-shell className="flex min-h-dvh flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
        <a
          href="#main-content"
          className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-body-sm text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
        >{messages.copy}</a>
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            href="/admin"
            className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-md bg-primary font-heading text-base font-bold text-primary-foreground">{messages.copy2}</span>
            <span className="hidden leading-tight sm:block">
              <span className="block font-heading text-h4 text-foreground">{productMessages.shortName}</span>
              <span className="block text-caption text-subtle-foreground">{isSuperAdmin ? messages.displayName : messages.text}</span>
            </span>
            <span className="sr-only sm:hidden">{productMessages.shortName}</span>
          </Link>
          <span aria-hidden="true" className="hidden h-6 w-px bg-border sm:block" />
          {isSuperAdmin ? (
            <CohortSwitcher cohorts={cohorts} />
          ) : groupCohort ? (
            <div
              role="group"
              aria-label={groupCohort.label}
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-border px-2 sm:px-3"
            >
              <CohortMonogram code={groupCohort.cohortCode} status={groupCohort.status} size="sm" />
              <span className="min-w-0 truncate text-body-sm font-medium text-foreground">
                {cohortNameWithoutCode(groupCohort.cohortCode, groupCohort.label)}
              </span>
            </div>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <Avatar size="sm">
              {user.image && <AvatarImage src={user.image} alt={displayName} />}
              <AvatarFallback>{displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="hidden max-w-40 truncate text-body-sm font-medium text-foreground md:inline">{displayName}</span>
            <form action={signOutAction}>
              <Button type="submit" variant="ghost" size="sm" className="size-11 px-0 sm:size-auto sm:min-h-11 sm:px-3">
                <LogOutIcon aria-hidden />
                <span className="hidden sm:inline">{messages.signOut}</span>
                <span className="sr-only sm:hidden">{messages.signOut}</span>
              </Button>
            </form>
          </div>
        </div>
        <AdminNavBar isSuperAdmin={isSuperAdmin} groupAdminCohortCode={groupAdminCohortCode} pendingUsers={pendingUsers} />
      </header>
      <PageTransition className="min-w-0">
        {children}
      </PageTransition>
      <footer className="mt-auto border-t border-border/60 py-4 text-center">
        <Link
          href="/privacy"
          className="inline-flex min-h-11 items-center text-caption text-subtle-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:rounded-sm focus-visible:ring-3 focus-visible:ring-ring"
        >
          {commonPrivacyMessages.pageTitle}
        </Link>
      </footer>
    </div>
  );
}
