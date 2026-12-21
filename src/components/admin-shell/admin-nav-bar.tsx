"use client";

import { adminShellAdminNavBarMessages as messages } from "@/i18n/messages/th/admin/admin-shell";


import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { m } from "motion/react";
import { usePathname } from "next/navigation";
import { CheckIcon, ChevronDownIcon, MenuIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { useReportCounts } from "@/components/problem-reports/counts-provider";
import { getAdminNav } from "@/lib/admin-nav/model";
import { resolveActiveItem } from "@/components/nav/nav-active";
import { cn } from "@/lib/utils";

/** One navigation landmark: horizontal tabs on desktop and a single full-width menu on phones. */
export function AdminNavBar({
  isSuperAdmin,
  groupAdminCohortCode,
  pendingUsers,
}: {
  isSuperAdmin: boolean;
  groupAdminCohortCode: string | null;
  pendingUsers: number;
}) {
  const pathname = usePathname();
  const reports = useReportCounts();
  const selectedCohortCode = /^\/admin\/(\d{2})(?:\/|$)/.exec(pathname)?.[1] ?? null;
  const [pendingSlipCount, setPendingSlipCount] = useState<{ cohortCode: string; count: number } | null>(null);

  useEffect(() => {
    if (!selectedCohortCode) return;
    const controller = new AbortController();

    void fetch(`/api/admin/${selectedCohortCode}/pending-slip-count`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return await response.json() as { count?: unknown };
      })
      .then((result) => {
        if (!result) return;
        const count = typeof result.count === "number" && Number.isInteger(result.count) && result.count > 0
          ? result.count
          : 0;
        setPendingSlipCount({ cohortCode: selectedCohortCode, count });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
      });

    return () => controller.abort();
  }, [selectedCohortCode]);

  const selectedCohortPendingCount = selectedCohortCode && pendingSlipCount?.cohortCode === selectedCohortCode
    ? pendingSlipCount.count
    : 0;
  const model = getAdminNav({
    pathname,
    isSuperAdmin,
    groupAdminCohortCode,
    pendingUsers,
    pendingSlipReviews: selectedCohortPendingCount,
    newReports: reports?.new,
  });
  const activeItem = resolveActiveItem(model.flatItems, pathname);
  // Inside a cohort the "back to all cohorts" badge counts system work, so it must not inflate the cohort menu badge.
  const inCohortScope = /^\/admin\/\d{2}(?:\/|$)/.test(pathname);
  const menuPendingCount = model.flatItems.reduce(
    (total, item) => total + (inCohortScope && item.href === "/admin" ? 0 : item.badge ?? 0),
    0,
  );
  const mobilePendingCount = inCohortScope ? selectedCohortPendingCount : menuPendingCount;
  const mobilePendingLabel = inCohortScope ? messages.mobilePendingLabel : messages.mobilePendingLabel2;
  const reviewItem = inCohortScope
    ? model.flatItems.find((item) => item.badgeLabel === messages.mobilePendingLabel)
    : null;
  const mobileGroups = reviewItem
    ? [
        { label: messages.label, items: [reviewItem] },
        ...model.groups
          .map((group) => ({ ...group, items: group.items.filter((item) => item.href !== reviewItem.href) }))
          .filter((group) => group.items.length > 0),
      ]
    : model.groups;

  if (model.flatItems.length === 0) return null;

  return (
    <nav aria-label={model.label} className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
      <div className={cn("-mb-px hidden items-stretch gap-1 overflow-x-auto [scrollbar-width:none] lg:flex", !inCohortScope && "gap-0.5")}>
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
                    "relative inline-flex min-h-11 shrink-0 items-center gap-2 rounded-t-md px-2.5 text-body-sm whitespace-nowrap outline-none transition-colors duration-150 focus-visible:ring-3 focus-visible:ring-ring",
                    !inCohortScope && "px-1.5 2xl:px-2.5",
                    isActive ? "font-medium text-foreground" : "text-subtle-foreground hover:bg-secondary/60 hover:text-foreground",
                  )}
                >
                  {/* Ten cohort tabs only fit 1024px without icons; icons return from 1280px. */}
                  <Icon aria-hidden className={cn("hidden size-4 shrink-0", inCohortScope ? "xl:block" : "2xl:block")} />
                  {item.label}
                  {Boolean(item.badge && item.badge > 0) && (
                    <>
                      <Badge variant="warning" className="px-2 font-money tabular-nums">{item.badge!.toLocaleString("th-TH")}</Badge>
                      <span className="sr-only">{item.badgeLabel ?? messages.mobilePendingLabel2}</span>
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

      <div className="flex min-w-0 py-1.5 lg:hidden">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" className="h-auto min-h-11 w-full min-w-0 justify-between whitespace-nowrap py-2" />}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap">
              <MenuIcon aria-hidden />
              <span data-mobile-nav-label className="min-w-0 flex-1 whitespace-nowrap text-left leading-tight">{activeItem?.label ?? messages.select}</span>
              {mobilePendingCount > 0 && (
                <>
                  <Badge
                    data-mobile-pending-slip-count={inCohortScope ? "true" : undefined}
                    variant="warning"
                    className="shrink-0"
                  >
                    {mobilePendingCount.toLocaleString("th-TH")}
                  </Badge>
                  <span className="sr-only">{mobilePendingLabel}</span>
                </>
              )}
            </span>
            <ChevronDownIcon aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
            {mobileGroups.map((group, index) => (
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
                        className={cn(
                          "h-auto min-h-11 gap-2 px-3 py-2 text-body-sm",
                          isActive && "bg-secondary font-medium",
                          item.badgeLabel === messages.mobilePendingLabel && "border border-warning/30 bg-warning/[0.08]",
                        )}
                      >
                        <Icon aria-hidden className="size-4 shrink-0 text-subtle-foreground" />
                        <span data-mobile-menu-label className="min-w-0 flex-1 whitespace-nowrap">{item.label}</span>
                        {Boolean(item.badge && item.badge > 0) && (
                          <>
                            <Badge variant="warning">{item.badge!.toLocaleString("th-TH")}</Badge>
                            <span className="sr-only">{item.badgeLabel ?? messages.mobilePendingLabel2}</span>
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
