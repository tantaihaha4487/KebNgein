"use client";

import { Fragment } from "react";
import Link from "next/link";
import { m } from "motion/react";
import { usePathname } from "next/navigation";
import { CheckIcon, ChevronDownIcon, MenuIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SPRING } from "@/lib/motion";
import { getAdminNav } from "@/lib/admin-nav/model";
import { resolveActiveItem } from "@/components/nav/nav-active";
import { cn } from "@/lib/utils";

/** One navigation landmark: horizontal tabs on desktop, stacked shortcut and menu rows on phones. */
export function AdminNavBar({
  isSuperAdmin,
  groupAdminCohortCode,
  pendingUsers,
  pendingSlipReviews,
}: {
  isSuperAdmin: boolean;
  groupAdminCohortCode: string | null;
  pendingUsers: number;
  pendingSlipReviews: number;
}) {
  const pathname = usePathname();
  const model = getAdminNav({ pathname, isSuperAdmin, groupAdminCohortCode, pendingUsers, pendingSlipReviews });
  const activeItem = resolveActiveItem(model.flatItems, pathname);
  const mobilePrimaryItem = model.flatItems.find((item) => item.href === model.mobilePrimaryHref);
  const showMobilePrimary = Boolean(mobilePrimaryItem && activeItem?.href !== mobilePrimaryItem.href);
  // Inside a cohort the "back to all cohorts" badge counts system work, so it must not inflate the cohort menu badge.
  const inCohortScope = /^\/admin\/\d{2}(?:\/|$)/.test(pathname);
  const menuPendingCount = model.flatItems.reduce(
    (total, item) => total + (inCohortScope && item.href === "/admin" ? 0 : item.badge ?? 0),
    0,
  );

  if (model.flatItems.length === 0) return null;

  return (
    <nav aria-label={model.label} className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
      <div className="-mb-px hidden items-stretch gap-1 overflow-x-auto [scrollbar-width:none] lg:flex">
        {model.groups.map((group, groupIndex) => (
          <Fragment key={group.label ?? `ungrouped-${groupIndex}`}>
            {groupIndex > 0 && <span aria-hidden="true" className="mx-0.5 my-3 w-px shrink-0 bg-border" />}
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = item.href === activeItem?.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "relative inline-flex min-h-11 shrink-0 items-center gap-2 rounded-t-md px-2.5 text-body-sm whitespace-nowrap outline-none transition-colors duration-150 focus-visible:ring-3 focus-visible:ring-ring/25",
                    isActive ? "font-medium text-foreground" : "text-subtle-foreground hover:bg-secondary/60 hover:text-foreground",
                  )}
                >
                  {/* Ten cohort tabs only fit 1024px without icons; icons return from 1280px. */}
                  <Icon aria-hidden className="hidden size-4 shrink-0 xl:block" />
                  {item.label}
                  {Boolean(item.badge && item.badge > 0) && (
                    <>
                      <Badge variant="warning" className="px-2 font-money tabular-nums">{item.badge!.toLocaleString("th-TH")}</Badge>
                      <span className="sr-only">{item.badgeLabel ?? "รายการรอดำเนินการ"}</span>
                    </>
                  )}
                  {isActive && (
                    <m.span
                      aria-hidden
                      layoutId="admin-nav-indicator"
                      transition={SPRING}
                      className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary"
                    />
                  )}
                </Link>
              );
            })}
          </Fragment>
        ))}
      </div>

      <div className="flex min-w-0 flex-col gap-2 py-2 lg:hidden">
        {showMobilePrimary && mobilePrimaryItem && (
          <Link
            href={mobilePrimaryItem.href}
            className={buttonVariants({ variant: "outline", className: "h-auto min-h-11 w-full min-w-0 justify-between gap-2 px-3 py-2" })}
          >
            <span data-mobile-nav-label className="min-w-0 flex-1 whitespace-nowrap text-left leading-tight">{mobilePrimaryItem.label}</span>
            {Boolean(mobilePrimaryItem.badge && mobilePrimaryItem.badge > 0) && (
              <>
                <Badge variant="warning" className="shrink-0">{mobilePrimaryItem.badge!.toLocaleString("th-TH")}</Badge>
                <span className="sr-only">{mobilePrimaryItem.badgeLabel ?? "รายการรอดำเนินการ"}</span>
              </>
            )}
          </Link>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" className="h-auto min-h-11 w-full min-w-0 justify-between whitespace-nowrap py-2" />}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap">
              <MenuIcon aria-hidden />
              <span data-mobile-nav-label className="min-w-0 flex-1 whitespace-nowrap text-left leading-tight">{activeItem?.label ?? "เลือกหน้า"}</span>
              {menuPendingCount > 0 && (
                <>
                  <Badge variant="warning" className="shrink-0">{menuPendingCount.toLocaleString("th-TH")}</Badge>
                  <span className="sr-only">รายการรอดำเนินการ</span>
                </>
              )}
            </span>
            <ChevronDownIcon aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
            {model.groups.map((group, index) => (
              <div key={group.label ?? `ungrouped-${index}`}>
                {index > 0 && <DropdownMenuSeparator />}
                <DropdownMenuGroup>
                  {group.label && <DropdownMenuLabel className="px-3 py-2 text-caption text-subtle-foreground">{group.label}</DropdownMenuLabel>}
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = item.href === activeItem?.href;
                    return (
                      <DropdownMenuItem
                        key={item.href}
                        render={<Link href={item.href} />}
                        aria-current={isActive ? "page" : undefined}
                        className={cn("h-auto min-h-11 gap-2 whitespace-normal px-3 py-2 text-body-sm", isActive && "bg-secondary font-medium")}
                      >
                        <Icon aria-hidden className="size-4 shrink-0 text-subtle-foreground" />
                        <span className="min-w-0 flex-1 whitespace-normal break-words">{item.label}</span>
                        {Boolean(item.badge && item.badge > 0) && (
                          <>
                            <Badge variant="warning">{item.badge!.toLocaleString("th-TH")}</Badge>
                            <span className="sr-only">{item.badgeLabel ?? "รายการรอดำเนินการ"}</span>
                          </>
                        )}
                        {isActive && <CheckIcon aria-hidden />}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuGroup>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}
