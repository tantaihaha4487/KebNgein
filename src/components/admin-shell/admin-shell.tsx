import { adminShellAdminShellMessages as messages, adminShellOwnPaymentsMessages as ownMessages } from "@/i18n/messages/th/admin/admin-shell";
import { productMessages } from "@/i18n/messages/th/common/product";

import Link from "next/link";
import type { Session } from "next-auth";
import { WalletIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { SignOutConfirmation } from "@/components/nav/sign-out-confirmation";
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
  ownOpenCount,
  signOutAction,
}: {
  children: React.ReactNode;
  user: Session["user"];
  isSuperAdmin: boolean;
  groupAdminCohortCode: string | null;
  groupCohort: CohortSwitcherOption | null;
  cohorts: CohortSwitcherOption[];
  pendingUsers: number;
  /** The admin's own unpaid items; null when they are not a student. */
  ownOpenCount: number | null;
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
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-1 px-2 min-[375px]:gap-2 min-[375px]:px-4 sm:gap-3 sm:px-6 lg:px-8">
          <Link
            href="/admin"
            className="flex min-h-11 shrink-0 items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span aria-hidden="true" className="flex size-8 items-center justify-center min-[375px]:size-9 rounded-md bg-primary font-heading text-base font-bold text-primary-foreground">{messages.copy2}</span>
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
            {ownOpenCount !== null && (
              <Link
                href="/dashboard"
                className="flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md px-1 text-body-sm min-[375px]:gap-1.5 min-[375px]:px-2 font-medium text-foreground outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring"
              >
                <WalletIcon className="size-4 shrink-0" aria-hidden />
                <span className="sr-only">{ownMessages.link}</span>
                <span aria-hidden className="hidden min-[375px]:inline md:hidden">{ownMessages.mobileLink}</span>
                <span aria-hidden className="hidden md:inline">{ownMessages.link}</span>
                {ownOpenCount > 0 && (
                  <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-caption font-semibold text-primary-foreground">
                    {ownOpenCount}
                    <span className="sr-only">{ownMessages.pending}</span>
                  </span>
                )}
              </Link>
            )}
            <Avatar size="sm">
              {user.image && <AvatarImage src={user.image} alt={displayName} />}
              <AvatarFallback>{displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="hidden max-w-40 truncate text-body-sm font-medium text-foreground md:inline">{displayName}</span>
            <SignOutConfirmation
              className="size-11 px-0 sm:size-auto sm:min-h-11 sm:px-3"
              signOutAction={signOutAction}
            />
          </div>
        </div>
        <AdminNavBar isSuperAdmin={isSuperAdmin} groupAdminCohortCode={groupAdminCohortCode} pendingUsers={pendingUsers} />
      </header>
      <PageTransition className="min-w-0">
        {children}
      </PageTransition>
    </div>
  );
}
