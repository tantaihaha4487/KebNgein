import Link from "next/link";
import type { Session } from "next-auth";
import { LogOutIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { NavLinks, type NavItem } from "@/components/nav/nav-links";
import { AdminNavigation } from "@/components/nav/admin-navigation";
import { CohortSwitcher, type CohortSwitcherOption } from "@/components/nav/cohort-switcher";
import { signOut } from "@/auth";

export function TopNav({
  title,
  user,
  navItems,
  navLabel,
  mobilePrimaryHref,
  homeHref = "/dashboard",
  isSuperAdmin,
  cohorts,
  groupAdminCohortCode,
  pendingUsers = 0,
}: {
  title: string;
  user: Session["user"];
  navItems?: NavItem[];
  navLabel?: string;
  mobilePrimaryHref?: string;
  homeHref?: string;
  isSuperAdmin?: boolean;
  cohorts?: CohortSwitcherOption[];
  groupAdminCohortCode?: string | null;
  pendingUsers?: number;
}) {
  const displayName = user.name ?? user.email ?? "";

  return (
    <header className="sticky top-0 z-40 flex flex-col border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
      <a href="#main-content" className="sr-only z-50 rounded-md bg-primary px-4 py-3 text-body-sm text-primary-foreground focus:not-sr-only focus:absolute focus:left-4 focus:top-3">ไปยังเนื้อหา</a>
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href={homeHref}
            className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
          >
            <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-md bg-primary font-heading text-base font-bold text-primary-foreground">
              ฿
            </span>
            <span className="truncate font-heading text-h4 text-foreground">{title}</span>
          </Link>
          {isSuperAdmin && <CohortSwitcher cohorts={cohorts ?? []} />}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <Avatar size="sm">
              {user.image && <AvatarImage src={user.image} alt={displayName} />}
              <AvatarFallback>{displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="hidden max-w-40 truncate text-body-sm font-medium text-foreground sm:inline">
              {displayName}
            </span>
          </div>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            {/* Compact on desktop, but never below the 44px touch target on a phone —
                where it collapses to an icon and is the easiest thing to mis-tap. */}
            <Button
              type="submit"
              variant="ghost"
              size="sm"
              className="size-11 px-0 sm:size-auto sm:px-3.5"
            >
              <LogOutIcon aria-hidden />
              <span className="hidden sm:inline">ออกจากระบบ</span>
              <span className="sr-only sm:hidden">ออกจากระบบ</span>
            </Button>
          </form>
        </div>
      </div>
      {isSuperAdmin !== undefined ? (
        <AdminNavigation
          isSuperAdmin={isSuperAdmin}
          groupAdminCohortCode={groupAdminCohortCode ?? null}
          pendingUsers={pendingUsers}
        />
      ) : navItems && navItems.length > 0 ? (
        <div className="mx-auto w-full max-w-6xl px-4">
          <NavLinks items={navItems} label={navLabel} mobilePrimaryHref={mobilePrimaryHref} />
        </div>
      ) : null}
    </header>
  );
}
